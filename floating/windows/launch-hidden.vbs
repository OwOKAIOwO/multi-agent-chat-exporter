' Launch the WPF floating Chat Exporter icon completely hidden (zero console flash).
Dim shell, fso, ps1Path, extraArgs, i, arg, cmd
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

If WScript.Arguments.Count >= 1 Then
  ps1Path = WScript.Arguments(0)
Else
  ps1Path = fso.BuildPath(fso.GetParentFolderName(WScript.ScriptFullName), "chat-exporter-float.ps1")
End If

extraArgs = ""
For i = 1 To WScript.Arguments.Count - 1
  arg = WScript.Arguments(i)
  If InStr(arg, " ") > 0 Then
    extraArgs = extraArgs & " """ & arg & """"
  Else
    extraArgs = extraArgs & " " & arg
  End If
Next

cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File """ & ps1Path & """" & extraArgs
shell.Run cmd, 0, False
