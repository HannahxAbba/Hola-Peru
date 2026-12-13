# ¡Hola, Perú! — Spanish ↔ English flashcards

A cute, offline-ready flashcard app for Latin American / Peruvian Spanish.
It is plain HTML, CSS and JavaScript with no build step, no backend and no login.

```
index.html            the app's screens
styles.css            design, 3D flip, gold shimmer
app.js                app logic: rounds, leveling, streak, sounds, swipe, storage
cards.js              ← the decks; edit this to add cards
audio-key.js          turns a card into its audio filename (shared by app + script)
audio/                pronunciation MP3s (es/ and en/) + manifest.json
scripts/generate-audio.js   one-time Azure audio builder (runs on your computer)
.env.example          template for your Azure key (copy to .env, never commit)
sw.js                 offline support (service worker)
manifest.webmanifest  home-screen app info
icons/                app icons
netlify.toml          Netlify settings (optional)
```

## How it works
- Each round has up to 10 cards. Tap a card to flip it, then press **¡Lo sé! ✓** or **Otra vez ✗**. You can also swipe right or left after flipping.
- A missed card goes to the back of the line. The round ends only when every card has been answered correctly.
- Every 25 correct answers is one level. Levels 1–2 show words, levels 3–4 add short phrases, and level 5+ adds full travel sentences.
- Cards you keep missing come up more often in later rounds.
- Your progress is saved in this browser on this device (localStorage).

## Pronunciation 🔊
- Each card's front has a gold **speaker** button. Tap it to hear the word without flipping the card. Tap the card anywhere else to flip.
- **🐢** plays it slowly. You can also **press and hold** any speaker for slow audio.
- The back has a small speaker to replay the translation.
- **Settings → Pronunciación**: *Reproducir audio automáticamente* (on by default) speaks each new card as it appears. *Velocidad de voz* switches between Normal and Lenta.
- Audio follows the card direction. In Español → Inglés mode the front speaks Spanish (Camila, a Peruvian voice). In Inglés → Español mode the front speaks English (Jenny, a US voice).
- *Efectos de sonido* (the chimes) is a separate switch.
- Voices come from MP3 files made once with Microsoft Azure. If a card has no MP3 yet (for example a card you just added), the phone's own voice reads it instead.
- All MP3s are saved for offline use the first time you open the app online. That's about 17 MB.

## Add your own cards
Open `cards.js` and add a line to any deck:
```js
['¿Dónde está el mercado?', 'Where is the market?', S],
```
`W` = word, `P` = phrase, `S` = sentence. To make a new deck, copy a whole deck block and give it a new `id`.
Then run the audio script again (`node scripts/generate-audio.js`). It only makes audio for the new cards.
Finally, change `CACHE_VERSION` in `sw.js` (for example from `'hola-peru-v2'` to `'hola-peru-v3'`) so installed copies pick up the change.

If you change the *text* of an existing card, its id changes too, so it gets fresh audio automatically.
If you only change its *translation*, delete that card's two `audio/en/…` files and re-run the script.

## Generating the audio with Azure (free)

You only need this when you add cards. The audio for the built-in decks is already in `audio/`.

**1. Create a free Azure account**
1. Go to **https://azure.microsoft.com/free** and sign up. It asks for a card to verify identity, but the free Speech tier doesn't charge.

**2. Create a Speech resource**
1. In **https://portal.azure.com**, search the top bar for **Speech service** and open it. (It may be listed as *Speech services* under *Azure AI services*.)
2. Click **+ Create**.
3. Fill in the form:
   - **Subscription**: your free subscription
   - **Resource group**: *Create new* → `hola-peru`
   - **Region**: **East US**. Camila's Peruvian voice is available there.
   - **Name**: anything unique, for example `hola-peru-voz`
   - **Pricing tier**: **Free F0**. It includes 0.5 million characters a month; all the decks together use about 16,000 (including the slow versions).
4. Click **Review + create**, then **Create**, and wait about a minute. Then click **Go to resource**.

**3. Copy your key and region**
1. In the resource's left menu, open **Keys and Endpoint**.
2. Copy **KEY 1** and note the **Location/Region**, for example `eastus`.

**4. Put them in `.env`**
1. In the `hola-peru` folder, copy `.env.example` to a new file named `.env`.
2. Paste the key after `AZURE_SPEECH_KEY=` and the region after `AZURE_SPEECH_REGION=`. Save the file.
3. `.env` is listed in `.gitignore`, so it never goes to GitHub. Don't paste the key anywhere else.

**5. Run the script**
1. Install **Node.js 18 or newer** from https://nodejs.org (the LTS version).
2. Open Terminal (Mac) or PowerShell (Windows) and run:
   ```bash
   cd path/to/hola-peru
   node scripts/generate-audio.js --dry-run   # shows how many files it will make
   node scripts/generate-audio.js             # makes them
   ```
3. Each card gets 4 files: Spanish and English, each at normal and slow speed. Existing files are skipped.
   The free tier has a per-minute limit; when Azure says "slow down", the script waits and retries by itself.
   You can stop it with Ctrl+C and run it again later; it continues where it left off.
4. Use `--no-slow` to skip the slow versions. The app then plays the normal file at 75% speed instead.
5. Deploy the folder again (see below) so your phone gets the new audio.

> **Keep your key private.** Before dragging the folder onto Netlify Drop, move `.env` out of the folder. (`netlify.toml` also blocks `/.env` as a backup.)
> If your key is ever shared by accident, go to **Keys and Endpoint** in Azure, click **Regenerate Key 1**, and update `.env`.

## Try it on your computer
```bash
cd hola-peru
python3 -m http.server 8000
```
Then open http://localhost:8000. Opening `index.html` directly also works, but offline mode only works when the app is served over http(s).

## Deploy for free

### Option A: Netlify Drop (easiest, about 2 minutes)
1. Go to **https://app.netlify.com/drop** and sign up or log in (free).
2. Move `.env` out of the folder if you made one. Then drag the whole `hola-peru` folder onto the page.
3. Netlify gives you a link like `https://random-name-123.netlify.app`.
4. Optional: go to **Site configuration → Change site name** to get something like `hola-peru-tuya.netlify.app`.
5. To update later, open your site in Netlify, go to **Deploys**, and drag the folder onto the page again.

### Option B: GitHub Pages
1. Create a free account at github.com, then click **New repository**. Name it, for example, `hola-peru`, and make it **Public**.
2. The audio folder has over 1,000 files, which is too many for GitHub's in-browser uploader (it takes about 100 at a time). Use the free **GitHub Desktop** app instead (desktop.github.com):
   - Click **File → Add local repository**, choose the `hola-peru` folder, and accept the offer to *create a repository* there.
   - Click **Publish repository**. Untick *Keep this code private* (free Pages sites must be public), then publish.
   - `.gitignore` keeps `.env` out automatically. Check that `.env` isn't in the list of changed files before you commit.
3. Go to **Settings → Pages**. Under *Build and deployment*, choose **Deploy from a branch**, select branch `main` and folder `/ (root)`, and click **Save**.
4. Wait about 1 minute. Your app will be live at `https://YOUR-USERNAME.github.io/hola-peru/`.

## Add it to your iPhone home screen
1. Open your site's link in **Safari** (it must be Safari).
2. Tap the **Share** button (the square with an arrow pointing up).
3. Scroll down and tap **Add to Home Screen**. You may need to tap **Edit Actions** first if it's hidden.
4. Keep the name "¡Hola, Perú!" and tap **Add**.
5. Open it once from the home screen while you're online, and give it a minute to save the app and all the audio for offline use. After that it works in airplane mode, which helps on the train to Machu Picchu. 🦙

**Tips**
- Audio starts when you tap **¡Empezar!**. iPhones only allow sound after a tap, so that first tap unlocks auto-play for the rest of the session.
- If you don't hear sounds, check the volume and that the silent switch is off. iOS can mute web audio in silent mode.
- Progress lives on the phone, in the home-screen app. Deleting the app from your home screen erases its progress.
- After you deploy changes, close the app and reopen it (sometimes twice) to get the new version.
