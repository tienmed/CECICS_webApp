Option Explicit
' =============================================================================
' CECICS Silent Background Task Launcher (0 Console Flash - [P0-NO-CONSOLE-FLASH])
' Usage: wscript.exe //B //NoLogo "<repo>\scripts\run_hidden_task.vbs" "<bat_file>"
' =============================================================================
Dim fso, shell, scriptDir, batName, batPath, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

If WScript.Arguments.Count < 1 Then
  WScript.Quit 1
End If

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
batName = WScript.Arguments(0)
batPath = fso.BuildPath(scriptDir, batName)

If Not fso.FileExists(batPath) Then
  WScript.Quit 2
End If

cmd = "cmd.exe /c """ & batPath & """"
Dim exitCode
exitCode = shell.Run(cmd, 0, True)
WScript.Quit exitCode
