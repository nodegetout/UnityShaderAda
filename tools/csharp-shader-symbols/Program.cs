using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

record Request(string Root, string[]? Responses, Dictionary<string, string> Drafts,
    string? File, int? Offset, string? EditorDirectory, string? ProjectData);
record MSBuildData(MSBuildAssembly[] Projects);
record MSBuildAssembly(string Name, string OutputPath, string LangVersion, bool AllowUnsafeBlocks,
    string[] SourceFiles, string[] Defines, string[] ReferencedAssemblyNames, string[] ReferencePaths);
record Part(string Name, int Start, int End, string Style);
record Use(string Name, int Start, int End, string Style, Part[]? Parts,
    int ExpressionStart, int ExpressionEnd, bool RenameBlocked);
record Completion(int Start, int End, string Style, string Before, string After);
record Span(int Start, int End);
record FileUses(string File, string Hash, List<Use> Uses, Span[] Disabled);
record Result(List<FileUses> Files, Completion? Completion);

static class Program
{
    static readonly StringComparer Paths = OperatingSystem.IsWindows() ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;
    static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    static void Main()
    {
        var input = JsonSerializer.Deserialize<Request>(Console.In.ReadToEnd(), Json)
            ?? throw new InvalidOperationException("Missing Shader.Find request");
        Console.WriteLine(JsonSerializer.Serialize(new ShaderIndex(input).Run(), Json));
    }

    sealed class ShaderIndex
    {
        readonly Request request;
        readonly CSharpCommandLineArguments[] assemblies;
        readonly Dictionary<string, CSharpCommandLineArguments> outputs = new(Paths);
        readonly Dictionary<CSharpCommandLineArguments, CSharpCompilation> compilations = new();
        readonly Dictionary<string, PortableExecutableReference> metadata = new(Paths);
        readonly Dictionary<string, string> sources = new(Paths);
        readonly Dictionary<string, string> drafts;

        public ShaderIndex(Request request)
        {
            this.request = request;
            drafts = new(request.Drafts, Paths);
            var arguments = request.ProjectData is string projectData
                ? MSBuildArguments(projectData)
                : (request.Responses ?? Array.Empty<string>()).Select(file =>
                {
                    if (!File.Exists(file)) throw new IOException("Unity compiler response is missing");
                    return new[] { "@" + file };
                });
            assemblies = arguments.Select(args =>
                CSharpCommandLineParser.Default.Parse(args, request.Root, sdkDirectory: null)).ToArray();
            foreach (var assembly in assemblies)
            {
                if (assembly.OutputFileName != null)
                    outputs[Path.GetFullPath(Path.Combine(assembly.OutputDirectory, assembly.OutputFileName), request.Root)] = assembly;
                if (assembly.OutputRefFilePath != null)
                    outputs[Path.GetFullPath(assembly.OutputRefFilePath, request.Root)] = assembly;
            }
        }

        IEnumerable<string[]> MSBuildArguments(string projectData)
        {
            var data = JsonSerializer.Deserialize<MSBuildData>(File.ReadAllText(projectData), Json)
                ?? throw new InvalidOperationException("Unity MSBuild compilation inputs are missing");
            var byName = data.Projects.ToDictionary(assembly => assembly.Name, StringComparer.Ordinal);
            var msbuild = Path.Combine(request.Root, "Library", "MSBuild");
            foreach (var assembly in data.Projects)
            {
                var repeatedNames = assembly.ReferencePaths.GroupBy(Path.GetFileNameWithoutExtension, StringComparer.Ordinal)
                    .Where(group => group.Skip(1).Any()).Select(group => group.Key).ToHashSet(StringComparer.Ordinal);
                var references = assembly.ReferencePaths.Select(file =>
                {
                    var name = Path.GetFileNameWithoutExtension(file);
                    // Unity may use an intermediate output or a shared build-cache copy.
                    // The declared project edge identifies the source of either one.
                    if (!repeatedNames.Contains(name) && assembly.ReferencedAssemblyNames.Contains(name, StringComparer.Ordinal) &&
                        byName.TryGetValue(name, out var dependency))
                        return dependency.OutputPath;
                    return file;
                });
                var args = new List<string>
                {
                    "-target:library",
                    "-nostdlib+",
                    "-out:" + Quote(assembly.OutputPath),
                    "-langversion:" + assembly.LangVersion,
                    assembly.AllowUnsafeBlocks ? "-unsafe+" : "-unsafe-",
                };
                args.AddRange(assembly.Defines.Select(define => "-define:" + define));
                args.AddRange(references.Select(file => "-reference:" + Quote(file)));
                args.AddRange(assembly.SourceFiles.Select(Quote));
                var response = Path.Combine(msbuild, "ResponseFiles", assembly.Name + ".rsp");
                if (IsWithin(Path.Combine(msbuild, "ResponseFiles"), response) && File.Exists(response))
                    args.Add("@" + response);
                yield return args.ToArray();
            }
        }

        public Result Run()
        {
            var files = new List<FileUses>();
            Completion? completion = null;
            foreach (var assembly in assemblies)
            {
                var sourceFiles = assembly.SourceFiles.Where(file =>
                    request.File == null || Paths.Equals(file.Path, request.File)).Select(file => file.Path).ToHashSet(Paths);
                sourceFiles.RemoveWhere(file =>
                {
                    var text = ReadSource(file);
                    // An identifier can spell Find with C#'s Unicode escape syntax.
                    return !text.Contains("Find", StringComparison.Ordinal) && !text.Contains("\\u", StringComparison.Ordinal) &&
                        !text.Contains("\\U", StringComparison.Ordinal);
                });
                if (sourceFiles.Count == 0) continue;
                var compilation = Compile(assembly, new());
                var engine = FindEngineMethod(compilation);
                foreach (var tree in compilation.SyntaxTrees)
                {
                    if (!sourceFiles.Contains(tree.FilePath)) continue;
                    var syntax = tree.GetRoot();
                    var model = compilation.GetSemanticModel(tree);
                    var generated = syntax.GetLeadingTrivia().ToFullString().Contains("<auto-generated", StringComparison.OrdinalIgnoreCase) ||
                        IsGeneratedName(tree.FilePath);
                    var uses = new List<Use>();
                    var invocations = syntax.DescendantNodes().OfType<InvocationExpressionSyntax>()
                        .Where(call => call.ArgumentList.Arguments.Count == 1 && IsFind(call.Expression));
                    foreach (var call in engine == null ? Enumerable.Empty<InvocationExpressionSyntax>() : invocations)
                    {
                        var argument = call.ArgumentList.Arguments[0];
                        if (argument.NameColon != null && argument.NameColon.Name.Identifier.ValueText != engine!.Parameters[0].Name) continue;
                        var expression = argument.Expression;
                        var symbol = model.GetSymbolInfo(call);
                        if (SymbolEqualityComparer.Default.Equals(engine, symbol.Symbol))
                        {
                            var constant = model.GetConstantValue(expression);
                            // Roslyn can fold a runtime interpolation even before C# 10 permits it in a constant expression.
                            if (constant.HasValue && constant.Value is string { Length: > 0 } name &&
                                (compilation.LanguageVersion >= LanguageVersion.CSharp10 ||
                                 !expression.DescendantNodesAndSelf().Any(node => node is InterpolatedStringExpressionSyntax)) &&
                                !model.GetDiagnostics(expression.Span).Any(issue => issue.Severity == DiagnosticSeverity.Error))
                            {
                                var parts = Leaves(expression).Select(LiteralPart).ToArray();
                                var tokens = expression.DescendantTrivia(descendIntoTrivia: true)
                                    .Where(trivia => expression.Span.Contains(trivia.Span)).ToArray();
                                var hasDirective = tokens.Any(trivia => trivia.IsDirective);
                                if (parts.All(part => part != null))
                                {
                                    var literals = parts.Select(part => part!).ToArray();
                                    var first = literals[0];
                                    uses.Add(new(name, first.Start, literals[^1].End, first.Style, literals.Length > 1 ? literals : null,
                                        expression.SpanStart, expression.Span.End, generated || hasDirective));
                                }
                                else
                                {
                                    // Patch the call itself. The constant may also serve unrelated consumers.
                                    var hasComment = tokens.Any(trivia => trivia.IsKind(SyntaxKind.SingleLineCommentTrivia) ||
                                        trivia.IsKind(SyntaxKind.MultiLineCommentTrivia));
                                    uses.Add(new(name, expression.SpanStart, expression.Span.End, "expression", null,
                                        expression.SpanStart, expression.Span.End, generated || hasDirective || hasComment));
                                }
                            }
                        }
                        if (request.Offset is int offset && expression.SpanStart <= offset && offset <= expression.Span.End &&
                            (SymbolEqualityComparer.Default.Equals(engine, symbol.Symbol) ||
                            (expression.ContainsDiagnostics && symbol.CandidateSymbols.Length == 1 &&
                                SymbolEqualityComparer.Default.Equals(engine, symbol.CandidateSymbols[0]))))
                        {
                            completion ??= CompletionAt(model, expression, offset);
                        }
                    }
                    var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(ReadSource(tree.FilePath))));
                    var disabled = syntax.DescendantTrivia().Where(trivia => trivia.IsKind(SyntaxKind.DisabledTextTrivia))
                        .Select(trivia => new Span(trivia.SpanStart, trivia.Span.End)).ToArray();
                    files.Add(new(tree.FilePath, hash.ToLowerInvariant(), uses, disabled));
                }
            }
            return new(files, completion);
        }

        IMethodSymbol? FindEngineMethod(CSharpCompilation compilation)
        {
            foreach (var reference in compilation.References.OfType<PortableExecutableReference>())
            {
                if (reference.FilePath is not string file ||
                    !Paths.Equals(Path.GetFileName(file), "UnityEngine.CoreModule.dll")) continue;
                if (request.EditorDirectory is string directory)
                {
                    var siblingPlaybackEngines = OperatingSystem.IsMacOS() &&
                        Path.GetDirectoryName(directory) is string macApp &&
                        macApp.EndsWith(".app", StringComparison.OrdinalIgnoreCase) &&
                        Path.GetDirectoryName(macApp) is string install
                            ? Path.Combine(install, "PlaybackEngines") : null;
                    if (!IsWithin(directory, file) &&
                        (siblingPlaybackEngines == null || !IsWithin(siblingPlaybackEngines, file))) continue;
                }
                if (compilation.GetAssemblyOrModuleSymbol(reference) is not IAssemblySymbol assembly ||
                    assembly.Identity.Name != "UnityEngine.CoreModule") continue;
                var shader = assembly.GetTypeByMetadataName("UnityEngine.Shader");
                return shader?.GetMembers("Find").OfType<IMethodSymbol>().SingleOrDefault(method =>
                    method.DeclaredAccessibility == Accessibility.Public && method.IsStatic && method.Arity == 0 &&
                    method.Parameters.Length == 1 && method.Parameters[0].Type.SpecialType == SpecialType.System_String &&
                    SymbolEqualityComparer.Default.Equals(method.ReturnType, shader));
            }
            return null;
        }

        CSharpCompilation Compile(CSharpCommandLineArguments assembly, HashSet<CSharpCommandLineArguments> stack)
        {
            if (compilations.TryGetValue(assembly, out var cached)) return cached;
            stack.Add(assembly);
            var trees = assembly.SourceFiles.DistinctBy(file => file.Path, Paths)
                .Select(file => CSharpSyntaxTree.ParseText(ReadSource(file.Path), assembly.ParseOptions, file.Path));
            var references = new List<MetadataReference>();
            foreach (var reference in assembly.MetadataReferences)
            {
                var path = Path.GetFullPath(reference.Reference, request.Root);
                if (outputs.TryGetValue(path, out var dependency) && !stack.Contains(dependency) &&
                    reference.Properties.Kind == MetadataImageKind.Assembly)
                {
                    references.Add(Compile(dependency, stack).ToMetadataReference(
                        reference.Properties.Aliases, reference.Properties.EmbedInteropTypes));
                    continue;
                }
                if (!File.Exists(path))
                {
                    path = assembly.ReferencePaths.Select(directory => Path.GetFullPath(reference.Reference, directory))
                        .FirstOrDefault(File.Exists);
                    if (path == null) continue;
                }
                if (!metadata.TryGetValue(path, out var file))
                {
                    file = MetadataReference.CreateFromFile(path);
                    metadata.Add(path, file);
                }
                references.Add(file.WithProperties(reference.Properties));
            }
            stack.Remove(assembly);
            var compilation = CSharpCompilation.Create(assembly.CompilationName, trees, references,
                assembly.CompilationOptions.WithAssemblyIdentityComparer(DesktopAssemblyIdentityComparer.Default));
            compilations.Add(assembly, compilation);
            return compilation;
        }

        string ReadSource(string file)
        {
            if (drafts.TryGetValue(file, out var draft)) return draft;
            if (!sources.TryGetValue(file, out var text))
            {
                text = Encoding.UTF8.GetString(File.ReadAllBytes(file));
                sources.Add(file, text);
            }
            return text;
        }
    }

    static string Quote(string path) => "\"" + path + "\"";

    static bool IsWithin(string directory, string file)
    {
        var relative = Path.GetRelativePath(directory, file);
        return !Path.IsPathFullyQualified(relative) &&
            !relative.StartsWith(".." + Path.DirectorySeparatorChar, StringComparison.Ordinal);
    }

    static bool IsGeneratedName(string file) =>
        file.EndsWith(".g.cs", StringComparison.OrdinalIgnoreCase) ||
        file.EndsWith(".g.i.cs", StringComparison.OrdinalIgnoreCase) ||
        file.EndsWith(".generated.cs", StringComparison.OrdinalIgnoreCase) ||
        file.EndsWith(".designer.cs", StringComparison.OrdinalIgnoreCase);

    static bool IsFind(ExpressionSyntax expression) => expression switch
    {
        MemberAccessExpressionSyntax member => member.Name.Identifier.ValueText == "Find",
        IdentifierNameSyntax input => input.Identifier.ValueText == "Find",
        _ => false
    };

    static IEnumerable<ExpressionSyntax> Leaves(ExpressionSyntax expression)
    {
        while (expression is ParenthesizedExpressionSyntax parenthesized) expression = parenthesized.Expression;
        if (expression is BinaryExpressionSyntax add && add.IsKind(SyntaxKind.AddExpression))
            return Leaves(add.Left).Concat(Leaves(add.Right));
        return new[] { expression };
    }

    static Part? LiteralPart(ExpressionSyntax expression)
    {
        if (expression is not LiteralExpressionSyntax literal || !literal.IsKind(SyntaxKind.StringLiteralExpression) ||
            !literal.Token.IsKind(SyntaxKind.StringLiteralToken)) return null;
        var token = literal.Token;
        var verbatim = token.Text.StartsWith("@\"", StringComparison.Ordinal);
        var start = token.SpanStart + (verbatim ? 2 : 1);
        var closed = token.GetDiagnostics().All(issue => issue.Id != "CS1010" && issue.Id != "CS1039");
        return new(token.ValueText, start, Math.Max(start, token.Span.End - (closed ? 1 : 0)), verbatim ? "verbatim" : "regular");
    }

    static Completion? CompletionAt(SemanticModel model, ExpressionSyntax expression, int offset)
    {
        var before = new StringBuilder();
        var after = new StringBuilder();
        Part? active = null;
        foreach (var leaf in Leaves(expression))
        {
            var literal = LiteralPart(leaf);
            if (literal != null && literal.Start <= offset && offset <= literal.End)
            {
                active = literal;
                continue;
            }
            var constant = model.GetConstantValue(leaf);
            if (!constant.HasValue || constant.Value is not string text) return null;
            (active == null ? before : after).Append(text);
        }
        return active == null ? null : new(active.Start, active.End, active.Style, before.ToString(), after.ToString());
    }
}
