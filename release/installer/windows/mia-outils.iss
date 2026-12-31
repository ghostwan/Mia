; Installateur Windows des outils de Mia (Inno Setup 6), construit par build-windows.ps1 :
; copie install-tools.ps1 et l'hôte natif, puis lance install-tools.ps1 dans une fenêtre (questions,
; connexion à GitHub). Pour l'utilisateur seul, sans droit administrateur. La désinstallation (Paramètres →
; Applications) retire les outils et la déclaration de l'hôte auprès des navigateurs.
; Options de install-tools.ps1 : /args="-NoPrompt" (installation silencieuse /VERYSILENT, tests).
#ifndef MyVersion
  #define MyVersion "0.0.0"
#endif

[Setup]
AppId={{5E0C3B5D-6E1B-4C55-9C1A-4D4D3A0F6A11}
AppName=Outils de Mia
AppVersion={#MyVersion}
AppPublisher=Mia
VersionInfoVersion={#MyVersion}
DefaultDirName={localappdata}\Mia\installateur
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
PrivilegesRequired=lowest
OutputDir=..\..\..\dist
OutputBaseFilename=Mia-Outils-Windows
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
UninstallDisplayName=Outils de Mia

[Languages]
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"

[Messages]
fr.WelcomeLabel2=Les outils de Mia relient l'extension aux programmes de cet ordinateur : la CLI GitHub Copilot (installée si besoin, avec Node.js) et, en option, la transcription locale des réunions.%n%nUne fenêtre s'ouvrira pour vous poser deux questions et vous connecter à GitHub.

[Files]
Source: "install-tools.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\..\native\mia-host.mjs"; DestDir: "{app}\native"; Flags: ignoreversion
Source: "..\..\..\native\platform.mjs"; DestDir: "{app}\native"; Flags: ignoreversion
Source: "..\..\..\native\signal.mjs"; DestDir: "{app}\native"; Flags: ignoreversion
Source: "..\..\..\native\code.mjs"; DestDir: "{app}\native"; Flags: ignoreversion
Source: "..\..\..\native\gradle.mjs"; DestDir: "{app}\native"; Flags: ignoreversion
Source: "..\..\..\native\commit.mjs"; DestDir: "{app}\native"; Flags: ignoreversion
Source: "..\..\..\native\xcode.mjs"; DestDir: "{app}\native"; Flags: ignoreversion
Source: "..\..\..\native\capture.mjs"; DestDir: "{app}\native"; Flags: ignoreversion
Source: "..\..\..\native\remote\qr.mjs"; DestDir: "{app}\native\remote"; Flags: ignoreversion
Source: "..\..\..\native\mia-transcribe.py"; DestDir: "{app}\native"; Flags: ignoreversion
Source: "..\..\..\native\mia-speak.py"; DestDir: "{app}\native"; Flags: ignoreversion
Source: "..\..\..\native\install.ps1"; DestDir: "{app}\native"; Flags: ignoreversion

[Run]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\install-tools.ps1"" {param:args|-PauseAtEnd}"; StatusMsg: "Installation des outils de Mia (fenêtre ouverte)…"; Flags: waituntilterminated

[UninstallDelete]
Type: filesandordirs; Name: "{localappdata}\Mia\outils"

[Code]
// Déclarations de l'hôte écrites par install.ps1 (registre de l'utilisateur), retirées à la désinstallation.
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then
  begin
    RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Google\Chrome\NativeMessagingHosts\com.mia.host');
    RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Chromium\NativeMessagingHosts\com.mia.host');
    RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Microsoft\Edge\NativeMessagingHosts\com.mia.host');
    RegDeleteKeyIncludingSubkeys(HKCU, 'Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.mia.host');
  end;
end;
