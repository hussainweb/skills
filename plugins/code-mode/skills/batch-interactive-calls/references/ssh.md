# One SSH connection, reused

One `ssh host 'bash -s'` session with a script is the first choice (see SKILL.md). Use a shared connection when the work has to be several separate commands on the same host: an `rsync` or `scp` between two checks, a long wait between a change and its check, or output you need to read before deciding the next command.

OpenSSH can keep one authenticated connection open and send later commands through it. Only the first command touches the key.

Put the options in a small wrapper in the scratch directory. A shell variable does not survive from one command to the next in an agent's shell, and does not split into words in every shell:

```sh
cat > "$SCRATCH/sshm" <<'EOF'
#!/bin/sh
exec ssh -o ControlMaster=auto -o ControlPersist=10m -o ControlPath="$HOME/.ssh/cm-%C" "$@"
EOF
chmod +x "$SCRATCH/sshm"

"$SCRATCH/sshm" -fN host </dev/null >/dev/null 2>&1   # the only authentication
"$SCRATCH/sshm" host 'bash -s' < "$SCRATCH/checks.sh"
rsync -a -e "$SCRATCH/sshm" ./conf/ host:/etc/pulse/
"$SCRATCH/sshm" host 'systemctl restart pulse && systemctl is-active pulse'
"$SCRATCH/sshm" -O exit host                          # close it when the step is done
```

- **Open the master with `-fN` and all three streams redirected**, as shown. Without that it keeps the command's output open and the command never returns.
- **Keep the socket path short.** A Unix socket path has a limit near 100 characters, which a scratch directory can exceed. `~/.ssh/cm-%C` is short and in a directory only the user can read.
- **Close it** with `-O exit` when the step is done; `-O check` says whether it is still open. `ControlPersist` closes an idle one after the time given.
- **If the user's `~/.ssh/config` already sets `ControlMaster`** for the host, plain `ssh host` reuses the connection and no wrapper is needed.
- **Several hosts**: one master each, opened once. `%C` in the path keeps them apart.
- **`git` over SSH** uses the same connection when `GIT_SSH_COMMAND` points at the wrapper.

Checked with OpenSSH 10.2: one authentication for the whole sequence, and no command left hanging.
