; HOME PC : programme d'installation pour Windows (Inno Setup 6).
; Fabriqué et essayé par .github/workflows/installation.yml. Une seule page, sans droits d'administrateur,
; sauf pour l'étape facultative qui ouvre le pare-feu au téléphone.
#ifndef Version
  #error Donnez la version : ISCC /DVersion=24 home-pc.iss
#endif

[Setup]
AppId={{6F0B7C1E-3A57-4E0B-9C59-7D1B4E2A9F24}
AppName=HOME PC
AppVersion={#Version}
AppVerName=HOME PC
AppPublisher=HOME PC
AppPublisherURL=https://github.com/nathanlaunay49-ui/home-pc
VersionInfoVersion={#Version}.0.0.0
DefaultDirName={localappdata}\Programs\HOME PC
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
DisableWelcomePage=yes
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
CloseApplications=no
RestartApplications=no
SetupIconFile=..\HOME PC\app\icones\home-pc.ico
UninstallDisplayIcon={app}\app\icones\home-pc.ico
WizardSmallImageFile=petite-55.png,petite-110.png,petite-165.png
WizardImageFile=grande-164.png,grande-328.png
#if Ver >= EncodeVer(6, 6, 0)
WizardStyle=modern dark
#else
WizardStyle=modern
#endif
Compression=lzma2/max
SolidCompression=yes
OutputDir=sortie
OutputBaseFilename=HOME-PC-Installation

[Languages]
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"

[Messages]
fr.WizardSelectTasks=Installer HOME PC
fr.SelectTasksDesc=Commandez ce PC depuis votre téléphone.
fr.SelectTasksLabel2=Gardez les choix ci-dessous si vous êtes chez vous, puis cliquez sur Installer.
fr.FinishedHeadingLabel=HOME PC est installé
fr.FinishedLabel=Il reste à relier votre téléphone : HOME PC va s'ouvrir et vous guider.
fr.FinishedLabelNoIcons=Il reste à relier votre téléphone : HOME PC va s'ouvrir et vous guider.
fr.ClickFinish=

[Tasks]
Name: "parefeu"; Description: "Autoriser mon téléphone à joindre ce PC (Windows demandera votre accord, et réglera le réseau actuel en « Privé »)"
Name: "bureau"; Description: "Mettre l'icône HOME PC sur le Bureau"

[Files]
Source: "..\HOME PC\*"; DestDir: "{app}"; Excludes: "\donnees,__pycache__,\version.json"; Flags: recursesubdirs ignoreversion
Source: "sortie\version.json"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\HOME PC"; Filename: "{app}\python\pythonw.exe"; Parameters: "-E -s -B -X utf8 ""{app}\lancer.py"" --application"; WorkingDir: "{app}"; IconFilename: "{app}\app\icones\home-pc.ico"; Comment: "Commander ce PC depuis le téléphone"
Name: "{autoprograms}\Réglages de HOME PC"; Filename: "{app}\python\pythonw.exe"; Parameters: "-E -s -B -X utf8 ""{app}\lancer.py"" --application --reglages"; WorkingDir: "{app}"; IconFilename: "{app}\app\icones\home-pc.ico"; Comment: "QR code et réglages de ce PC"
Name: "{autodesktop}\HOME PC"; Filename: "{app}\python\pythonw.exe"; Parameters: "-E -s -B -X utf8 ""{app}\lancer.py"" --application"; WorkingDir: "{app}"; IconFilename: "{app}\app\icones\home-pc.ico"; Comment: "Commander ce PC depuis le téléphone"; Tasks: bureau

[Run]
Filename: "{app}\python\pythonw.exe"; Parameters: "-E -s -B -X utf8 ""{app}\lancer.py"" --application --reglages"; WorkingDir: "{app}"; Description: "Ouvrir HOME PC"; Flags: postinstall nowait skipifsilent

[UninstallDelete]
; Les mises à jour ajoutent des fichiers que l'installateur ne connaît pas.
Type: filesandordirs; Name: "{app}\python"
Type: filesandordirs; Name: "{app}\app"
Type: files; Name: "{app}\*.py"
Type: files; Name: "{app}\version.json"
Type: files; Name: "{app}\LISEZ-MOI.md"
Type: files; Name: "{app}\Lancer HOME PC.bat"
Type: filesandordirs; Name: "{app}\donnees.reprise"

[Code]
const
  Adresse = 'http://127.0.0.1:8080/api/';
  CleDemarrage = 'Software\Microsoft\Windows\CurrentVersion\Run';
  CleApprouve = 'Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run';

var
  Oublier: Boolean;

function Demander(Methode, Chemin, Corps: String; var Reponse: String): Boolean;
var
  Requete: Variant;
begin
  Result := False;
  try
    Requete := CreateOleObject('WinHttp.WinHttpRequest.5.1');
    Requete.SetProxy(1);
    Requete.SetTimeouts(1500, 1500, 4000, 4000);
    Requete.Open(Methode, Adresse + Chemin, False);
    if Corps <> '' then Requete.SetRequestHeader('Content-Type', 'application/json');
    Requete.Send(Corps);
    Reponse := Requete.ResponseText;
    Result := Requete.Status = 200;
  except
  end;
end;

function HomePcRepond(): Boolean;
var
  Reponse: String;
begin
  Result := Demander('GET', 'etat', '', Reponse) and (Pos('"homepc"', Reponse) > 0);
end;

{ Demande à HOME PC de s'arrêter, d'où qu'il ait été lancé, puis attend qu'il ait fini. }
function Arreter(): Boolean;
var
  Reponse: String;
  I: Integer;
begin
  Result := not HomePcRepond();
  if Result then Exit;
  Demander('POST', 'pc/arreter', '{"ok":true}', Reponse);
  for I := 1 to 20 do begin
    Sleep(500);
    if not HomePcRepond() then begin
      Sleep(1500);
      Result := True;
      Exit;
    end;
  end;
end;

{ Ferme les fenêtres de HOME PC (Edge, avec son profil rangé dans ce dossier) et ce qui tourne encore depuis ce dossier. }
procedure FermerProgrammes();
var
  Localisateur, Service, Liste, P, V: Variant;
  I: Integer;
  Dossier, Ligne: String;
begin
  Dossier := Lowercase(ExpandConstant('{app}\'));
  try
    Localisateur := CreateOleObject('WbemScripting.SWbemLocator');
    Service := Localisateur.ConnectServer('.', 'root\cimv2');
    Liste := Service.ExecQuery('SELECT * FROM Win32_Process WHERE Name = ''msedge.exe'' OR Name = ''pythonw.exe'' OR Name = ''python.exe''');
    for I := 0 to Liste.Count - 1 do
      try
        P := Liste.ItemIndex(I);
        V := P.CommandLine;
        if not VarIsNull(V) then begin
          Ligne := V;
          Ligne := Lowercase(Ligne);
          if (Pos(Dossier + 'donnees\navigateur', Ligne) > 0) or (Pos(Dossier + 'python\', Ligne) > 0) then P.Terminate();
        end;
      except
      end;
  except
  end;
  Sleep(800);
end;

{ La version déjà installée, peut-être plus récente que ce fichier grâce aux mises à jour. }
function VersionInstallee(): Integer;
var
  Lignes: TArrayOfString;
  I: Integer;
begin
  Result := 0;
  if LoadStringsFromFile(ExpandConstant('{localappdata}\Programs\HOME PC\serveur.py'), Lignes) then
    for I := 0 to GetArrayLength(Lignes) - 1 do
      if Pos('VERSION = ', Lignes[I]) = 1 then begin
        Result := StrToIntDef(Trim(Copy(Lignes[I], 11, 6)), 0);
        Exit;
      end;
end;

function InitializeSetup(): Boolean;
begin
  Result := VersionInstallee() <= {#Version};
  if not Result then
    SuppressibleMsgBox('HOME PC est déjà installé, dans une version plus récente que ce fichier.' + #13#10 + 'Ouvrez-le depuis le menu Démarrer : il se met à jour tout seul.', mbInformation, MB_OK, IDOK);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if not Arreter() then
    Result := 'HOME PC est ouvert et ne s''arrête pas. Fermez sa fenêtre ou redémarrez le PC, puis recommencez.'
  else
    FermerProgrammes();
end;

function PowerShell(Commande: String): Boolean;
var
  Code: Integer;
begin
  Result := ShellExec('runas', ExpandConstant('{sysnative}\WindowsPowerShell\v1.0\powershell.exe'),
    '-NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "' + Commande + '"', '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
end;

{ Une seule demande d'accord : les deux Python de HOME PC, réseaux privés, appareils du même réseau seulement. }
function OuvrirPareFeu(): Boolean;
var
  Python: String;
begin
  Python := ExpandConstant('{app}\python\');
  StringChangeEx(Python, '''', '''''', True);
  Result := PowerShell('$ErrorActionPreference = ''Stop''; $p = ''' + Python + '''; ' +
    'Get-NetFirewallRule -DisplayName ''HOME PC'' -ErrorAction SilentlyContinue | Remove-NetFirewallRule; ' +
    'foreach ($n in ''python.exe'', ''pythonw.exe'') { ' +
      'Get-NetFirewallApplicationFilter -Program ($p + $n) -ErrorAction SilentlyContinue | Get-NetFirewallRule | Remove-NetFirewallRule; ' +
      'New-NetFirewallRule -DisplayName ''HOME PC'' -Direction Inbound -Action Allow -Program ($p + $n) -Profile Private -RemoteAddress LocalSubnet | Out-Null }; ' +
    'Get-NetConnectionProfile | Where-Object NetworkCategory -eq ''Public'' | Set-NetConnectionProfile -NetworkCategory Private -ErrorAction SilentlyContinue; exit 0');
end;

{ La seule page avant la copie : son bouton dit ce qu'il fait. }
procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID = wpSelectTasks then WizardForm.NextButton.Caption := SetupMessage(msgButtonInstall);
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if (CurStep = ssPostInstall) and WizardIsTaskSelected('parefeu') and not OuvrirPareFeu() then
    SuppressibleMsgBox('Le pare-feu n''a pas été réglé. Si Windows pose la question à l''ouverture de HOME PC, autorisez les réseaux privés.' + #13#10 +
      'Vous pouvez aussi relancer cette installation plus tard.', mbInformation, MB_OK, IDOK);
end;

{ ---------- Désinstallation ---------- }

function InitializeUninstall(): Boolean;
begin
  Result := Arreter();
  if not Result then
    SuppressibleMsgBox('HOME PC est ouvert et ne s''arrête pas. Redémarrez le PC, puis recommencez.', mbError, MB_OK, IDOK);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Ligne: String;
begin
  if CurUninstallStep = usUninstall then begin
    FermerProgrammes();
    Oublier := SuppressibleMsgBox('Garder vos réglages, vos appareils reliés et les voix téléchargées, pour une prochaine installation ?', mbConfirmation, MB_YESNO, IDYES) = IDNO;
    if RegQueryStringValue(HKCU, CleDemarrage, 'HOME PC', Ligne) and (Pos(Lowercase(ExpandConstant('{app}\')), Lowercase(Ligne)) > 0) then begin
      RegDeleteValue(HKCU, CleDemarrage, 'HOME PC');
      RegDeleteValue(HKCU, CleApprouve, 'HOME PC');
    end;
    PowerShell('Get-NetFirewallRule -DisplayName ''HOME PC'' -ErrorAction SilentlyContinue | Remove-NetFirewallRule; exit 0');
  end;
  if CurUninstallStep = usPostUninstall then begin
    DelTree(ExpandConstant('{app}\donnees\navigateur'), True, True, True);
    DelTree(ExpandConstant('{app}\donnees\miseajour'), True, True, True);
    if Oublier then DelTree(ExpandConstant('{app}\donnees'), True, True, True);
    RemoveDir(ExpandConstant('{app}\donnees'));
    RemoveDir(ExpandConstant('{app}'));
  end;
end;
