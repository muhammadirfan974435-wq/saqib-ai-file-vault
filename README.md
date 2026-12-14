# Saqib AI File Vault

A small browser app for uploading files to a private Supabase Storage bucket and creating temporary links that can be pasted into ChatGPT.

## Included
- Email/password sign-up and sign-in using Supabase Auth
- Upload multiple files (50 MB maximum per file)
- List and delete the signed-in user's files
- Create a signed download/view link valid for one hour
- Private bucket: `vault-files`

## Supabase project
This repository is configured with the project's URL and its **publishable** browser key. A publishable key is designed for browser use; never add a Supabase secret or service-role key to this repository.

Storage bucket and ownership policies were created in the Supabase project:
- Bucket: `vault-files` (private)
- Users can list/read their own folder, upload to their own folder, and delete their own files.
- File paths begin with the authenticated user's ID.

## Run
Open `index.html` through a static web host (or a local static server). Supabase JS v2 is loaded from jsDelivr.

If using GitHub Pages, enable it in **Settings → Pages** and select the `main` branch and `/(root)`. GitHub Pages hosting is separate from storing source code in this repository.

## Important limitations
- A copied signed URL expires after one hour.
- This vault does not automatically connect to ChatGPT or analyze videos. Paste a generated link into ChatGPT; whether a large video can be fetched/processed depends on ChatGPT's current file and URL handling.
- Keep private files private. Do not share your account password or publish signed links.
- Supabase free-plan storage and bandwidth quotas still apply.