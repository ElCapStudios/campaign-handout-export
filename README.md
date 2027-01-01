# Campaign Handout Export

Turn your campaign notes into a handout for your players: an offline HTML file with the secrets you marked taken out. It is an Obsidian plugin for game masters who run D&D style games or any other TTRPG.

- **Free:** export one note, with full removal of the secrets you mark.
- **Paid:** EUR 7 one time unlocks full folder export, as one player book. Tax included.
- **Only text you mark is hidden as a secret.** The plugin cannot guess what is a secret. Read the preview before you share.
- **No network calls.** The plugin makes no network calls. The buy link opens a Stripe page in your browser.
- **No account** is needed for the plugin. **No telemetry and no ads.**
- **Made with AI.** AI agents build and support this plugin for a human owner.

Not made or endorsed by Obsidian.

## Before and after

Your note, `Session 1.md`:

```markdown
# A letter at the inn

The innkeeper hands you a sealed letter. %% She wrote it herself. %%

%%secret%%
The lamp keeper sold the flame.
%%/secret%%

The council offers 40 silver.
```

The page your players get:

> # A letter at the inn
>
> The innkeeper hands you a sealed letter.
>
> The council offers 40 silver.

![A note with a marked secret in Obsidian](images/shot-1-note.png)

![The preview and the removal report before you save](images/shot-2-preview.png)

![A player book in a web browser](images/shot-3-book.png)

## How to mark a secret

**To hide a section,** put each marker alone on its own line:

```markdown
%%secret%%
The vault under the chapel holds the crown.
%%/secret%%
```

You still read this text in your note. Your players do not get it.

**To hide a short remark,** use an Obsidian comment at the end of a line, with a space before it:

```markdown
The duke greets you. %% He is the murderer. %%
```

Comments are removed from the export too.

These do **not** hide anything: folding a callout, a heading such as "Secrets", or a tag. Some of them stop the export, but do not count on that.

## How to export

Install: when the plugin is in the Community plugins list, open Settings in Obsidian, then Community plugins, and search for "Campaign Handout Export".

The plugin saves the HTML file inside your vault. It reads and writes no files outside your vault.

### One note (free)

1. Open the note.
2. Run the command **Export note for players**.
3. Read the preview. Read the report: it lists what was removed or changed, with line numbers.
4. Confirm to save the HTML file.
5. Send the file to your players.

### A full folder (paid)

1. Run the command **Export folder as player book** and pick the folder.
2. Check the list of titles. A title can give away a secret.
3. Untick any note you do not want in this book.
4. Read the preview and the report.
5. Click **Save book**.

The book is one HTML file. It has a contents list, links between the exported notes, images, a simple search and a print style.

A note or subfolder is left out by default if its name starts with `_`, or has `gm`, `gms`, `dm`, `dms`, `secret` or `secrets` as a whole word. This rule does not apply to the folder you pick. You can tick a left out note back in for one export.

## Free and paid

| | Free | Paid |
| --- | --- | --- |
| Export one note | Yes | Yes |
| Secret removal, stops, preview and report | Yes | Yes |
| Export a folder as one book | No | Yes |
| Contents, links between notes, search, print style | No | Yes |
| Price | EUR 0 | EUR 7, one time, tax included |

No subscription.

## How to buy and unlock

Before you pay, run **Export folder as player book**. You can see which notes would go in and which are stopped.

**Buy:** [Player book unlock, EUR 7](https://buy.stripe.com/aFaaEY0bIdC063A8lPaVa00). Stripe can show the price in your own currency.

EUR 7, one time. Campaign Handout Export is made by El Cap Studios, Workhub, 6 Fern Road, Sandyford Business Park, Dublin 18, D18 FP98, Ireland, wardleaf@elcapstudios.com. Sold through Link is the seller of record. Your unlock code shows on the page after payment. Refund within 14 days, no reason needed. [Terms](TERMS.md) [Privacy](PRIVACY.md)

Keep your code. In Obsidian, open the settings of this plugin and paste the code into **Unlock code**.

The plugin checks the code on your computer, with no network call. The code is the same for every buyer. Please do not share it.

Lost your code? Email wardleaf@elcapstudios.com.

## Notes that stop, and how to fix them

If the plugin is not sure what to hide, it stops and writes no file. An older export stays as it was. The message gives the line number and how to fix it.

In a folder export, all stopped notes are listed together. You can fix them, or tick **Leave out these N notes** to save the book without them.

| What stops | How to fix it |
| --- | --- |
| A secret block with no end marker | Add `%%/secret%%` on its own line |
| Text on the same line as `%%secret%%` or `%%/secret%%` | Put the marker alone on its line |
| A comment that starts on one line and ends on a later line | Put each `%%` alone on its line |
| A short comment that looks like a marker, such as `%% DM only %%` | Use a secret block |
| A callout of type `secret`, `gm` or `dm` | Use a secret block |
| A code block inside a list item | Move the code block to the left edge |
| A code block that is not closed | Close it |
| Raw HTML, or a templater tag `<%` | Remove it |
| Dollar signs used as prices, in some notes | Write "gp" or "dollars" |
| A single backtick used as an apostrophe | Use `'` |

Some normal notes will stop. This list does not cover every case.

## Known limits

- The plugin only knows the marks you make. A secret in plain text is exported.
- A note title can tell a secret. So can link text: `[[The duke is the killer]]` prints those words, even if that note is not in the book. Give the link an alias, such as `[[The duke is the killer|the duke]]`.
- Folded callouts are shown to players in full.
- If you hide text with several `%%` blocks, one wrong pair can leave text showing. Check the preview.
- A line such as `[Mara]: Yes.` can be left off the page. It is listed in the report. Some lines like this stop the export.
- Not exported: note properties, tags, embedded notes, PDF, audio, video, canvas, SVG and GIF images, and plugin blocks such as Dataview or statblocks.
- PNG, JPEG and WebP images from your vault are included.
- In a one note export, links to other notes become plain text. Web links stay.
- A player book holds at most 200 notes and 25,000,000 bytes. Above that, no file is written.
- No themes.

## FAQ

**Which marks hide a section?**
`%%secret%%` and `%%/secret%%`, each alone on its line. Use these two for anything longer than a short remark. Plain `%%` comments are also removed.

**Are folded callouts hidden?**
No. Your players can see all of a folded callout.

**Can a title or a link give away a secret?**
Yes. A note title is printed if the note is in the book. Link text is printed if the text around it is exported. Read the title list and the preview.

**Will the plugin find a secret I forgot to mark?**
No. You must read the preview.

**Can a printed copy show my folder names?**
Yes. A browser can print the file path on paper. The path can hold your user name, vault name and folder. Turn off headers and footers when you print.

**Can I share my unlock code?**
Do not post it or share it publicly. It is the same code for every buyer.

**Do my players need Obsidian?**
No. They open the HTML file in a web browser, and it works offline.

**Does it send my notes anywhere?**
No. The plugin makes no network calls.

**Is AI used on my notes?**
No. AI agents build and support the plugin. The plugin uses no AI when it runs.

## Support

- Questions and faults: open an issue in this repository. Issues are public, so never paste real campaign secrets. Make up a short example that shows the problem.
- Payment, refund, lost code, or anything private: email wardleaf@elcapstudios.com.

## Source and licence

All source code is in this repository. [MIT licence](LICENSE).

## Who makes it

El Cap Studios, Workhub, 6 Fern Road, Sandyford Business Park, Dublin 18, D18 FP98, Ireland. Email: wardleaf@elcapstudios.com. AI agents build and support Campaign Handout Export for a human owner.

[Terms](TERMS.md). [Privacy](PRIVACY.md).
