# Unity 所选材质的局部关键字实测

```sh
node tests/unity-material-selection/run.cjs \
  /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity 6000.7.1f1
```

脚本在临时工程中同时选中一个材质资产、一个含 Renderer 的 GameObject 和一个使用不同 Shader 的材质。Renderer 的共享材质数组包含重复的材质资产、场景用共享材质和不相关材质。

请求指定已导入的 Shader 和其 SHA-256。实测检查材质资产返回相对路径、场景材质返回空路径、各材质返回不同的已启用局部关键字。跨 Shader 材质和重复实例被排除，过期哈希被拒绝。清空 Unity 选择后得到空列表。测试前后 Shader 和材质文件校验值一致。

加上 `ADA_LIVE_HOST=1` 可同时启动隔离的 VS Code，验证两种材质分别更新活动变体和定义跳转。先运行 `npm run compile`，或用 `ADA_EXTENSION_ROOT` 指向从 VSIX 安装的扩展目录。

只读桥接操作使用 Unity 的 [Material.enabledKeywords](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Material-enabledKeywords.html) 与 [Renderer.sharedMaterials](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Renderer-sharedMaterials.html)。测试中的选择和素材准备发生在新建的临时工程，所有请求通过与日常相同的本地桥接队列运行。

使用 `ADA_CONFLICTED_MATERIAL=1 ADA_LIVE_HOST=1` 可运行双关键字材质用例。该模式在临时项目中把两个局部关键字放入同一变体组，并在保存的材质上启用两者。Unity 桥按字母顺序先返回蓝色关键字，VS Code 按 pragma 声明顺序先激活红色。宿主测试通过 F12 验证，关闭红色后恢复蓝色，并检查 Shader 和材质文件的字节保持一致。
