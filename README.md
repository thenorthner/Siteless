# Siteless

Business discovery platform that finds local businesses without websites — so agencies, freelancers, and sales teams can uncover high-converting leads in seconds.

Pick a niche, type a location, and get each business's phone, rating, number of reviews, website status, address and hours, sorted by how good a lead it is.

## Start

Needs [Node.js](https://nodejs.org) 20 or newer and Google Chrome.

- **Mac:** double-click `start.command`
- **Any system:** run `npm install` once, then `npm start`, and open http://localhost:4680

## Where the data comes from

| Source | Key needed | What you get |
|---|---|---|
| Google Maps (default) | No | Phone, rating, website, address, hours. Number of reviews only sometimes. |
| OpenStreetMap | No | Few phone numbers, no ratings |
| Google API | Yes | Everything, including the number of reviews |

The default opens Google Maps in a hidden Chrome window and reads the results list. Google's terms do not allow automated reading of Maps, so keep searches moderate. If Google asks for a robot check, the app stops and tells you; it does not try to get past it. If Google redesigns the page, `lib/maps.js` will need an update.

One results list stops at about 120 businesses. Standard and Deep split a busy area into smaller parts and search each (up to 5 and 21 lists).

### Google API key (optional)

Create a project with billing in [Google Cloud Console](https://console.cloud.google.com/), enable [Places API (New)](https://console.cloud.google.com/apis/library/places.googleapis.com), create a key restricted to it, and paste it under **Settings**. "Google API" then appears as a source.

Checked on 28 December 2026: 7,000 free searches a month with an Indian billing account, 1,000 elsewhere. The app stops at 1,000 until you change the limit in Settings.

## Lead score

| Points | For |
|---|---|
| 55 | No website listed (45 if there is only a social or listing page) |
| 20 | Phone number listed |
| up to 15 | More reviews |
| up to 10 | Rating of 3.5 or higher |

## Tracking calls

Every business in the results has a **Call result**: No answer, Call later, Will get back to me, Message sent, Interested, Became a client, Not interested or Wrong number. Choosing one saves it at once, adds it to that business's history and suggests a follow-up date you can change. **Add reply** records what they said.

**My leads** collects everyone you contacted; **Due now** lists follow-ups for today or earlier. The same business shows its call result again in later searches from the same source, and your last list reopens when you reload.

## Your data

Everything is in the `.siteless` folder in your home folder, including the key: `siteless.json` has leads, call history and settings, `searches.json` has your last 30 result lists. It stays there if you delete or re-download the app. Set `DATA_DIR` to use another folder.

For leads found with the Google API, only the place ID is saved with your own notes, because the API's terms do not allow keeping the rest. Their details are loaded live. Leads from the other sources are saved in full and appear in the CSV.

## Test

`npm test`
