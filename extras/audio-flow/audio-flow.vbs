' Starts audio-flow.mjs without a console window (the PhoneBox agent would show one for node.exe).
' Arguments: the path of node.exe, then the number from the panel, which is left out when the shortcut is just tapped.
v = "0"
If WScript.Arguments.Count > 1 Then If IsNumeric(WScript.Arguments(1)) Then v = WScript.Arguments(1)
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
CreateObject("WScript.Shell").Run """" & WScript.Arguments(0) & """ """ & dir & "\audio-flow.mjs"" " & v, 0, False
