# Fix a permission error

Get past a `Permission denied` error from the CLI. The error message shows which file was blocked, who owns it, and which user ran the command.

[File permissions](../reference/cli.md#file-permissions) explains the format and when checks run.

```text
error: cannot open `/roms/game.iso`: Permission denied (os error 13)
(`/roms/game.iso` is mode 0600 owned by 0:0; this process runs as 1000:1000)
```

In this example, `0:0` is the root (admin) user, `1000:1000` is your regular user account, and `mode 0600` means only the owner can read or write the file.

Match your situation:

- **Reading someone else's files.** Take ownership with `sudo chown "$USER" /path/to/file`, add yourself to the owning group, or copy the file into a folder you own.
- **Writing to a read-only folder.** Point `--output` at a folder you own. `rom-weaver` creates missing output folders, but never changes permissions on an existing one.
- **Output files owned by the wrong user.** New files use your user account and default file permissions; `rom-weaver` does not copy the original file's permissions.
- **Inside Docker.** The message adds a container hint when there is a user ID mismatch between Docker and the mounted host folder. Re-run with `--user "$(id -u):$(id -g)"` as shown in [Run in Docker](install-cli.md#run-in-docker).
