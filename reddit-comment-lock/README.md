# Reddit Comment Lock

Hides every comment on **www.reddit.com** and puts a **Show comments** button where they would be. Pressing it asks for your PIN. Comments then show on that post until you leave it, press **Hide comments**, or reload.

- **First use:** the button asks you to create a 4–12 digit PIN.
- **Change PIN:** press **Show comments**, then **Change PIN** in the dialog.
- **Wrong PIN:** after 5 wrong tries, you have to wait 30 seconds.
- **Forgot your PIN:** remove the extension and add it again. This clears the saved PIN.

It covers comment threads on post pages and the comments on user profiles. The PIN is stored as a salted hash in the extension's own storage. It's a speed bump, not real security: anyone can turn the extension off.

## Install in Vivaldi for Android

1. Put this folder on your phone. Either copy the `reddit-comment-lock` folder, or copy `reddit-comment-lock.zip` and unzip it.
2. In Vivaldi, open `vivaldi://extensions`.
3. Turn on **Developer mode**.
4. Tap **Load unpacked** and choose the `reddit-comment-lock` folder. If Vivaldi asks for a file instead, choose `reddit-comment-lock.zip`.
5. Open any Reddit post.

## Install as a userscript (fallback)

`reddit-comment-lock.user.js` is also a userscript. If loading the extension doesn't work, install **Tampermonkey** from the Chrome Web Store and add the script to it.

## Files

| File | What it is |
| --- | --- |
| `manifest.json` | Extension manifest (Manifest V3) |
| `reddit-comment-lock.user.js` | All of the code: the extension's content script, also usable as a userscript |
| `reddit-comment-lock.zip` | The two files above, zipped, for loading from a file |

If Reddit changes its page and comments start showing, the element names to update are in `TARGETS` at the top of the script.
