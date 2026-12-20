# Form Photo & Signature Prep

Resize, crop and compress an ID **photo** (300×300 px, max 100 KB) and a
**signature** (300×80 px, max 60 KB) for online job and government application
forms — entirely in your browser. Nothing is uploaded, ever.

**Live demo:** https://virabuilds.github.io/form-photo-signature-prep/
**Source code:** https://github.com/ViraBuilds/form-photo-signature-prep

## What it does

Many application portals (Teletalk-style form submissions used in Bangladesh
and similar systems) reject huge phone photos and grey scans of signatures.
This tool prepares both images to the exact specifications:

| Image     | Output size | Max file size | Extras                              |
|-----------|-------------|---------------|-------------------------------------|
| Photo     | 300×300 px  | ~100 KB       | grayscale-colour warning            |
| Signature | 300×80 px   | ~60 KB        | paper-whitening / ink darkening     |

Features:

- Drag-and-drop or file-picker upload for each image.
- Ratio-locked crop with a zoom slider and drag-to-pan.
- Live preview at the exact output size.
- Live readout: output dimensions in pixels and the real encoded JPG size in
  KB, updating as you drag the quality slider.
- Clear status messages: under limit / over limit / too-small warning (files
  under about 5 KB are rejected by some forms).
- "Auto-fit quality" button that binary-searches the JPG quality to land just
  under the max-KB limit while staying above the too-small floor when possible.
- Editable width / height / max-KB fields — the presets above are defaults,
  not hard limits.
- Signature clean-up: a threshold slider turns grey paper white and darkens
  the ink; the output JPG is on a white background.
- Photo colour check: warns if the photo looks grayscale, since many forms
  require a colour photo.
- Download each result as a JPG with a sensible filename
  (`photo_300x300.jpg`, `signature_300x80.jpg`), or download both at once.
- "Try with a sample" button that generates a synthetic sample image in your
  browser (clearly watermarked SAMPLE) so you can test the whole flow without
  uploading a real ID photo. Samples are for testing only — they are never
  presented as real photos or real results.

## Who it is for

Anyone submitting a job or government application form that asks for:

- a **300×300 px photo, max ~100 KB**, and
- a **300×80 px signature, max ~60 KB**,

typically uploaded through portals such as Bangladesh Teletalk-style
application systems. If your form demands different numbers, just type them
into the width / height / max-KB fields.

## Privacy

Everything runs 100% client-side in your browser using the canvas API. There
is no backend, no upload, no account, no analytics, no cookies. Your ID photo
and signature never leave your device. You can even disconnect from the
internet after loading the page and it will keep working.

## How to use

1. Open the demo link (or the page hosted anywhere).
2. Pick the **Photo** or **Signature** tab.
3. Drag your image onto the drop zone (or click it to browse).
4. Drag inside the frame to position the image; use the **Zoom** slider to
   crop tighter. The frame shows exactly what will be cropped.
5. For signatures, use the **Whiten paper & darken ink** slider until the
   background is clean white.
6. Watch the live readout — dimensions and the actual encoded file size. The
   status line tells you whether you are under the limit, over the limit, or
   in the "too small" danger zone.
7. Fine-tune with the **JPG quality** slider, or press **Auto-fit quality**
   and let the tool find the best quality that fits the limit.
8. Press **Download JPG** for each image, or **Download both** when both are
   ready.

## Running locally

It is plain HTML/CSS/JS with zero dependencies:

```bash
git clone https://github.com/ViraBuilds/form-photo-signature-prep.git
cd form-photo-signature-prep
# open index.html in your browser, or serve the folder:
python3 -m http.server 8000
# then visit http://localhost:8000
```

## Deploying on GitHub Pages

1. Push the files to a GitHub repository (all six files live in the repo
   root: `index.html`, `styles.css`, `app.js`, `README.md`, `LICENSE`,
   `.gitignore`).
2. In the repository, go to **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to *Deploy from a branch*,
   choose your main branch and the `/ (root)` folder, and save.
4. GitHub Pages builds the site; it will be available at
   `https://<username>.github.io/<repo-name>/` — for this project:
   https://virabuilds.github.io/form-photo-signature-prep/

No build step is needed; the page is fully static.

## Honest limits

- **Browser JPG encoding varies.** Chrome, Firefox and Safari ship different
  JPG encoders, so the exact file size for the same quality setting can differ
  a little between browsers. The size shown in the readout is the real size
  your browser produces, which is what you will download — but always re-check
  the downloaded file against your form's limit.
- **Always check your form's exact rules.** Some portals also enforce aspect
  ratio, background colour, file format, or dimension minimums beyond the
  numbers above. The tool is flexible, but it cannot guess your form.
- **Too-small files can be rejected.** Some forms reject files under ~5 KB as
  suspected junk or fraud. The tool warns you when the output drops below that
  floor; if even the highest quality lands under it, use a larger output size.
- **Whitening is simple thresholding, not magic.** The signature slider maps
  bright pixels to white and dark pixels to black with a linear stretch in
  between. It works well on grey paper scans, but heavy shadows, stains, or
  pencil marks may need manual editing first.
- **Quality is capped at 95%.** Beyond that, browser encoders add size without
  visible benefit.
- **EXIF orientation** is applied by the browser automatically, so rotated
  phone photos usually appear upright.

## Donate

If this tool saved you time, donations are appreciated:

- **TON:** `UQAdlJHWw-2wkhmYEQDVb-bfsNdwKEFfF5T4MtuBSw5GJrdD`
- **EVM:** `0xf38cAF0757B611fD625cA2c392b24D79025D62c9`

## License

[MIT](LICENSE) — © 2026 ViraBuilds


## Screenshots (live demo renders)

Desktop:

![Form Photo & Signature Prep live demo, desktop](https://api.microlink.io?url=https%3A%2F%2Fvirabuilds.github.io%2Fform-photo-signature-prep%2F&screenshot=true&meta=false&embed=screenshot.url)

Mobile (390px):

![Form Photo & Signature Prep live demo, mobile 390px](https://api.microlink.io?url=https%3A%2F%2Fvirabuilds.github.io%2Fform-photo-signature-prep%2F&screenshot=true&meta=false&embed=screenshot.url&viewport.width=390&viewport.height=844)
