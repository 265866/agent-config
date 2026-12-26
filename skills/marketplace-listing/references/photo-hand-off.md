# Hand item photos to the desktop

Read this when the user hands over item photos on a machine other than colton-desktop. The **listing-photos** skill is checked out only there. Copy the photos over, have a T3 task on the desktop run the skill, and copy the results back.

The hand-off needs `ssh desktop` and a T3 thread started on this machine in full-access mode. When the desktop is off, either one fails, or this is not a T3 thread, tell the user the photos were not edited and why, and carry on with the rest of the listing. Never edit the photos another way.

1. **Copy the photos over.** Run this in one shell call, because the variables do not outlive it, and note the printed `id`. When two photos share a file name, copy them under different names first.

   ```bash
   id=$(date +%Y%m%d-%H%M%S)
   ssh -o BatchMode=yes -o ConnectTimeout=10 desktop "mkdir Pictures\\Listings\\_incoming\\$id" &&
     scp -o BatchMode=yes <photos...> "desktop:Pictures/Listings/_incoming/$id/" &&
     echo "$id"
   ```

2. **Find the target.** `t3_environment_links` lists the machine labeled `colton-desktop`. When it is missing, expired, or unreachable, the user re-links it in T3 under Settings, Environments, Linked environments. In `t3_project_list` with its `environmentId`, take the project titled `.claude`.
3. **Start the task.** Call `delegate_task` with that `target.environmentId` and `target.projectId`, `target.providerInstanceId: "claudeAgent"`, `mode: "wait"`, and `timeoutMs: 45000`. Fill in this task, and add anything the user said about the photos:

   > You are a delegated T3 task. Do not ask the user anything; return any question in your reply instead. Use the listing-photos skill on the photos in `C:\Users\colton\Pictures\Listings\_incoming\<id>`. Write the final photos to its `listing` subfolder, and copy the skill's compare sheets to its `compare` subfolder. Reply with the skill's report, plus any model number and UPC you read.

4. **Wait.** Editing usually outlasts the call, and a timeout does not cancel the task. In a normal thread, T3 notifies this session when the task finishes, so work on the listing or end the turn until then. A delegated task calls `t3_thread_wait` on `remoteChild.threadId` with the same `environmentId`, and repeats it until the run completes. When the result does not include the report, get it with `t3_thread_read` on that thread.
5. **Copy the results back.** `<out>` is `<folder>/listing` when the user gave a folder, otherwise `~/Pictures/Listings/<YYYY-MM-DD>`.

   ```bash
   mkdir -p <out> &&
     scp -o BatchMode=yes -r "desktop:Pictures/Listings/_incoming/<id>/listing/*" <out>/ &&
     scp -o BatchMode=yes -r "desktop:Pictures/Listings/_incoming/<id>/compare" <scratch>/ &&
     echo copied
   ```

   The photos land in one subfolder of `<out>` per item. Wait for `copied`, because a file still being copied looks complete. Then check that every photo the report names arrived. View the compare sheets, and relay the report with this machine's paths.
6. **Clean up.** Only after that check, run `ssh -o BatchMode=yes desktop "rmdir /s /q Pictures\\Listings\\_incoming\\<id>"`. It holds copies; the originals are still here.
