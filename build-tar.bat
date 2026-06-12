@echo off
setlocal

set "BASE_IMAGE=%~1"
if "%BASE_IMAGE%"=="" set "BASE_IMAGE=docker.m.daocloud.io/library/python:3.11-slim"

set "OUTPUT_TAR=%~2"
if "%OUTPUT_TAR%"=="" set "OUTPUT_TAR=ipmi-tools-local.tar"

echo Building image with BASE_IMAGE=%BASE_IMAGE%
docker compose build --build-arg BASE_IMAGE=%BASE_IMAGE%
if errorlevel 1 goto :error

echo Saving image to %OUTPUT_TAR%
docker save -o "%OUTPUT_TAR%" ghcr.io/daiybh/ipmitools/ipmi-tools:main
if errorlevel 1 goto :error

echo Done: %OUTPUT_TAR%
exit /b 0

:error
echo Failed.
exit /b 1