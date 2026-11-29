# Run the archive on your own computer

You can run your own copy of the Malfoid Artwork Archive and browse your own saved images full-size, offline.
The gallery shows the works it finds in your images folder, with the same artist pages, timeline and search as the site.

## What you need

- [Git](https://git-scm.com/downloads), to download the archive.
- [Python](https://www.python.org/downloads/) 3.9 or newer.
  Nothing else needs installing.
- A folder with your images.
  Lay it out however you like, with as many subfolders as you want.
  The file names need to match the site's, such as `artist_handle-1234567890123456789-01.jpg`.
  Images saved with the [Twitter Media Harvest](https://github.com/EltonChou/TwitterMediaHarvest) extension's default naming already match.

## Set it up

1. Open Terminal (macOS or Linux) or PowerShell (Windows).
2. Download the archive:

   ```
   git clone https://github.com/Topovn/malfoid-artwork-archive.git
   cd malfoid-artwork-archive
   ```

3. Start it:

   ```
   python3 tools/serve.py
   ```

   On Windows, type `python` or `py` in place of `python3`.
4. The first time, it asks where your images are.
   Drag your images folder into the Terminal window and press Enter.
   It remembers the folder for next time.
5. Open http://127.0.0.1:8770/ in your browser.

Keep the Terminal window open while you browse.
To stop it, press Ctrl+C in that window.

## Change the folder

Click the folder button next to the logo at the top of the page.
Your computer's folder window opens; pick another folder and the page reloads with the works found there.

You can also choose the folder when you start it:

```
python3 tools/serve.py --media "/path/to/your/images"
```

If you move or rename your images folder, it asks for the folder again the next time you start it.

## Extra files

If you were given the extra files as a zip, unzip it into the archive folder; it lands in `data/private/site/`.
If you got a `site` folder, put it at `data/private/site/`, creating any folder that's missing.
Then reload the page.

- **Admin view:** the eye button next to the logo switches between the admin view, which shows every work, and the public view, which shows what visitors to the site see.
  Without the `site` folder, both views look the same.
- **More works:** the extra files also know works that aren't on the public site.
  They show up like any other works when the folder you choose holds them.

## Good to know

- Only works the archive knows and your folder holds show up.
  Images it doesn't know are left out.
- Files you add to the folder show up when you reload the page.
- If you press Enter without choosing a folder, the gallery shows every work and opens full-size images from the online copy.
  Click "Choose folder" at the top of the page to pick a folder later.
- To use another port, add `--port 8780` and open http://127.0.0.1:8780/ instead.
- Your favorites (the heart button) are saved in your copy only.

## Get the latest works

Stop it with Ctrl+C, then run:

```
git pull
python3 tools/serve.py
```

## Troubleshooting

- **The gallery shows 0 works.**
  The file names in your folder don't match the site's.
  Compare one of your file names with the "File" line in a work's details on the site.
  If the artist changed their handle since, the site shows the new handle there, and your file can keep the old one.
- **The folder window didn't appear.**
  It may be behind your browser; check your other windows.
- **`python3` isn't found.**
  Install Python from the link above; on Windows, try `py`.
- **To start over with the folder question,** delete the file `data/private/serve_media.json` in the archive folder.
