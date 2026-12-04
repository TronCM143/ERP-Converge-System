@echo off
setlocal
cd /d "%~dp0"
if not exist "converge_frontend\src\admin\AdminHomePage.tsx" goto wrongfolder
for /f "delims=" %%B in ('git branch --show-current') do set "currentBranch=%%B"
if not "%currentBranch%"=="Charles-development-branch" (
  echo Open Charles-development-branch first.
  goto done
)
for %%P in (inline external base) do (
  git apply --check "techops-patches/%%P.patch" >nul 2>&1
  if not errorlevel 1 (
    git apply "techops-patches/%%P.patch"
    if not errorlevel 1 echo Tech Operations added. Restart ERP and open /admin.
    goto done
  )
)
git apply --reverse --check "techops-patches/inline.patch" >nul 2>&1
if not errorlevel 1 (
  echo The fifth tile is already present.
) else (
  echo The files differ from the supported versions. Review your local edits with git status.
)
goto done
:wrongfolder
echo Extract this file and techops-patches into the ERP folder beside converge_frontend.
:done
pause
