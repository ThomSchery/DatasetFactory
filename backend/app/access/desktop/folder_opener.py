"""Show a workspace folder in the desktop file manager.

The browser cannot open a local folder, and the exports live inside the local
workspace, so the backend asks the operating system to reveal them. Only a
workspace-relative path enters: `Workspace.resolve_relpath` refuses absolute
paths and anything that escapes the workspace, and nothing reaches a shell.
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path
from typing import Literal, Protocol

from backend.app.access.store.workspace import Workspace, WorkspaceError

FolderOpenerCode = Literal["folder_missing", "folder_opener_unavailable"]


class FolderOpenerError(Exception):
    """A typed refusal the Manager maps onto a stable error code."""

    def __init__(self, code: FolderOpenerCode) -> None:
        super().__init__(code)
        self.code = code


class FolderOpener(Protocol):
    def open(self, relpath: str) -> None: ...


class SystemFolderOpener:
    """Explorer on Windows, Finder on macOS, the desktop default elsewhere."""

    def __init__(self, workspace: Workspace) -> None:
        self._workspace = workspace

    def open(self, relpath: str) -> None:
        try:
            folder = self._workspace.resolve_relpath(relpath)
        except WorkspaceError as error:
            raise FolderOpenerError("folder_missing") from error
        if not folder.is_dir():
            raise FolderOpenerError("folder_missing")
        try:
            _reveal(folder)
        except OSError as error:
            raise FolderOpenerError("folder_opener_unavailable") from error


def _reveal(folder: Path) -> None:
    if sys.platform == "win32":
        os.startfile(folder)  # a resolved workspace directory, no shell
        return
    command = "open" if sys.platform == "darwin" else "xdg-open"
    # A fixed program with the folder as one argument; no shell.
    subprocess.Popen(
        [command, str(folder)],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )


class DisabledFolderOpener:
    """For headless runs and tests: nothing to show a folder on."""

    def open(self, relpath: str) -> None:
        del relpath
        raise FolderOpenerError("folder_opener_unavailable")
