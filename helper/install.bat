@echo off
rem Lets the UBA Validator extension start the UBA inspector (relay\relay.exe) when its panel opens.
rem Run once per PC, and again if you move this folder. No admin rights needed.
reg add "HKCU\Software\Google\Chrome\NativeMessagingHosts\com.iimjobs.uba_relay" /ve /t REG_SZ /d "%~dp0relay\com.iimjobs.uba_relay.json" /f
echo.
echo Done. In Chrome, click the UBA Validator icon.
pause
