import {isFunctionMacro} from './preprocessorMacros';
import {unknownMacro} from './preprocessor';
import type {HlslGraphDeclaration, HlslGraphOccurrence, HlslGraphSite} from './hlslSymbolGraph';

interface ReplacementToken extends HlslGraphSite {
    call: boolean;
}

interface Evidence {
    token: ReplacementToken;
    target?: HlslGraphDeclaration;
    unresolved: boolean;
}

interface MacroBody {
    tokens: Evidence[];
    opaque: boolean;
}

const identity = (site: HlslGraphSite) => site.file + '\0' + site.start;

/** Track a replacement identifier at expansions, where its macro value is actually looked up. */
export function hlslMacroReplacementBindings() {
    const bodies = new Map<string, MacroBody>();
    return {
        define(declaration: HlslGraphDeclaration, tokens: ReplacementToken[], opaque: boolean) {
            const key = identity(declaration);
            if (!bodies.has(key)) bodies.set(key, {tokens: tokens.map(token => ({token, unresolved: false})), opaque});
        },
        expand(declaration: HlslGraphDeclaration, values: ReadonlyMap<string, string>,
            active: ReadonlyMap<string, HlslGraphDeclaration>, certain: boolean) {
            const seen = new Set<string>();
            function visit(macro: HlslGraphDeclaration, depth: number) {
                const key = identity(macro);
                const body = bodies.get(key);
                if (!body || seen.has(key)) return;
                seen.add(key);
                // A nested stringification or token-paste call can consume its arguments raw.
                // Keep that replacement list conservative rather than guessing what was expanded.
                if (body.opaque || body.tokens.some(({token}) => token.call && values.get(token.name)?.includes('#'))) {
                    for (const evidence of body.tokens) evidence.unresolved = true;
                    return;
                }
                for (const evidence of body.tokens) {
                    const {token} = evidence;
                    const value = values.get(token.name);
                    const target = active.get(token.name);
                    if (!certain || depth > 32 || !target || value === undefined || value === unknownMacro ||
                        isFunctionMacro(value) && !token.call || identity(target) === key ||
                        evidence.target && identity(evidence.target) !== identity(target)) {
                        evidence.unresolved = true;
                        continue;
                    }
                    evidence.target = target;
                    visit(target, depth + 1);
                }
            }
            visit(declaration, 0);
        },
        finish(occurrences: HlslGraphOccurrence[], sites: HlslGraphSite[], uncertain: HlslGraphSite[],
            dormant: HlslGraphSite[], blocked: Set<string>) {
            for (const body of bodies.values()) for (const {token, target, unresolved} of body.tokens) {
                const {call, ...site} = token;
                if (target && !unresolved) {
                    sites.push(site);
                    occurrences.push({...site, declaration: target});
                } else if (unresolved || body.opaque) {
                    blocked.add(site.name);
                    if (unresolved) uncertain.push(site);
                } else dormant.push(site);
            }
        },
    };
}
