# My Teacher

A study companion for my remaining BSc IT (Data Science) modules. It runs on my own computer, needs no API key, and costs nothing to use. It can also go online for free (Vercel and Supabase) so I can study from my phone; see [Putting it online](#putting-it-online). It gives me:

- **A plan for today** on the home screen, sized to the minutes I have that day and weighted towards the module with the nearest test or exam. It goes chapter by chapter, and only through the chapters I tick as being in my exam.
- **A reader** for my textbooks: the real PDF pages on my laptop or phone, opened at the pages the plan gives me. It downloads only the part of the book I'm reading.
- **Maths practice from the basics up**: negative numbers, fractions and algebra first, then the calculus in Mathematics 1A. Each topic has a short lesson and hints one step at a time. A wrong answer shows the right way straight away, step by step, then offers a similar problem. The computer makes the problems and checks the answers itself, so they are always right.
- **A route map of the degree.** Every remaining module is a station on its year's line, marked To do, Studying or Passed.
- **A tutor for each module** that answers from my own textbook and cites the PDF page.
- **Practice quizzes** built from textbook pages. Wrong answers become flashcards in one click.
- **Flashcards** with spaced repetition: cards I know come back less often.
- **Textbook search** across the PDFs I add to each module.
- **A study timer and log** that shows minutes per day for the last 15 weeks.
- **Orlando Pirates or Chelsea colours**: tap the skull-and-crossbones or the lion badge at the top left. The badges are my own drawings in the clubs' spirit, not the official crests.
- **An app on my phone or laptop that also works offline**: it installs from the browser, opens in its own window, and keeps working with no connection. See [Installing it as an app](#installing-it-as-an-app) and [Studying offline](#studying-offline).

## Start it

1. Install Node.js 20.12 or newer from https://nodejs.org (the LTS version is fine).
2. Double-click **`start.bat`**. The first run installs what it needs (about a minute).

The app opens at http://localhost:3000. Keep the black window open while studying; closing it stops the app.

## Two ways it works

**Textbook mode (always works, no AI).** The tutor shows the textbook pages that best match my question. Quizzes are fill-in-the-blank questions made from sentences in my textbook, and flashcards come from the book's definitions. Everything it shows comes straight from the book, so it can't invent wrong facts, but it can't explain things in its own words either.

**Free local AI (optional).** If [Ollama](https://ollama.com) is running, the tutor explains answers in its own words, works through examples, and can write quizzes and flashcards. The AI runs on this computer: nothing is sent to the internet and nothing is charged.

- Ollama is already installed here with the `llama3.2` model. Open **Ollama** from the Start menu before studying, then click **Check again** in the app's banner.
- `llama3.2` is small and fast but makes mistakes, especially in maths. Check its working against the textbook. For better answers, download a bigger free model by running this in a terminal (about 4.7 GB):

  ```
  ollama pull qwen2.5:7b
  ```

  The app picks it automatically. Answers will be slower, since this laptop runs the AI on its processor.
- To choose a model yourself, copy `.env.example` to `.env` and set `OLLAMA_MODEL`.

In the Quiz and Flashcards tabs I choose where questions come from: **my textbook** (instant) or **the local AI** (slower, a minute or more).

## Using it

1. Check the module list. It came from an AI chat, not from my academic record, so after the advisor confirms my remaining modules, fix it under **Edit module list** on the home screen.
2. Open a module, go to **Textbooks** and add the PDF of its prescribed book. The browser reads the PDF, then sends its text (for the tutor, quizzes and search) and the PDF itself (for the reader). The PDF needs selectable text; scanned pages can't be read.
3. Under the book, open **Chapters in your plan** and untick the chapters that aren't in my exam (the module guide lists what's examinable).
4. Read in the **Read** tab, and ask the **Tutor** questions. Page numbers like `p. 112` are PDF page numbers, as in the Read tab, and can differ from the numbers printed on the page.
5. Use **Practice quiz** and **Flashcards** to test myself, and the timer at the top to log study time.

### Today's plan

Open **Plan settings** under Today on the home screen and:

- add test and exam dates for each module;
- set how many minutes I can study on each day of the week (0 for a rest day);
- set how long a textbook page takes me (4 minutes to start; maths is often slower);
- set which page I'm up to in each book.

Each day the plan lists due flashcards, maths practice, the next pages to read and a quiz on those pages, for every module marked **Studying**. **Start** opens the right tab and starts the timer: for reading, the Read tab opens at the first page, and **I've read** under the page ticks the task and moves my bookmark on. The plan also says how many pages a day I need to finish before the exam, with 3 days left for revision.

Reading tasks follow the book's own table of contents: "Read 2.2 The Limit of a Function (OpenStax Calculus Volume 1, p. 124–135)". They end at the end of a section where one is close, and skip:

- chapters I've unticked under **Chapters in your plan** (Textbooks tab);
- front and back matter (contents, preface, appendices, answer key, index), until I tick it.

When a module has more than one book, the plan reads them in the order shown in the Textbooks tab (**Move up** changes it) and moves on to the next book when one is done. For Mathematics 1A, put them in the order Prealgebra, Elementary Algebra, Calculus Volume 1, and untick the Prealgebra and Algebra chapters I already know: the maths practice ladder shows which those are.

### Reading in the app

The **Read** tab shows the book's real pages, with pictures and maths. **Ask the tutor about this page** (with the local AI) explains the page on screen. **Text only** shows the page's text instead, which uses much less mobile data. Pages already read are kept by the browser, so turning back costs nothing.

A book needs its PDF for this. Books added before the reader existed show only their text until their PDF is attached: in any module's Textbooks tab, under **Attach PDFs**, choose the PDFs (all at once is fine, e.g. everything in the `textbooks` folder). Each is matched to my books by its number of pages, so one file can serve two modules, like Database Design. Books made from EPUB, notebooks or web pages (Operating Systems, Network Security's networking book, Project: Data Science) have no PDF and stay text only.

### Maths practice

It's in the **Maths practice** tab of Mathematics 1A. **Next step** starts at negative numbers and BODMAS and moves up one topic at a time once I get 4 of my last 5 right. A right answer only counts if I got it without hints. A wrong answer shows the worked solution at once, step by step, next to what I typed; **Try a similar one** then gives a fresh problem of the same kind. **Choose a topic** jumps to any topic, and **Mixed review** revises topics I've already done. These follow a typical first-year calculus course, so check my module guide for what's examinable.

## Textbooks already added

Free, openly licensed textbooks are already loaded for 11 modules (online too, once I've run `npm run push-to-supabase`). The files are in the `textbooks` folder, so I can read the pages the daily plan gives me:

- Mathematics 1A: OpenStax Prealgebra 2e (start here), Elementary Algebra 2e, Calculus Volume 1
- Statistics: OpenStax Introductory Statistics 2e
- Both database modules: Database Design 2nd ed. (Watt & Eng)
- IT Project Management: Project Management 2nd ed. (Watt)
- Cloud Computing: Overview of Cloud Computing (Wufka & Canonico)
- Internet Server Management: The Linux Command Line (Shotts)
- Web Development: Eloquent JavaScript (Haverbeke)
- Operating Systems: Operating Systems: Three Easy Pieces (as chapter PDFs)
- Network Security: Computer Systems Security (Tolboom) and Computer Networks: A Systems Approach
- Project: Data Science: Python Data Science Handbook

For the networking book, the data science handbook and the operating systems book, the app's page numbers are its own section numbers, not the book's. Read those online, or use the Textbooks tab search to find a topic.

To add a book from the command line (PDF, EPUB, Jupyter notebooks, or a Sphinx `.rst` book):

```
npm run import -- --module os --title "My OS book" path/to/book.pdf
```

Module ids are shown if I get one wrong. `--replace` swaps out an earlier copy with the same title. Usually it's simpler to add a PDF in the module's **Textbooks** tab.

## Putting it online

The app can run on [Vercel](https://vercel.com) with its data in [Supabase](https://supabase.com). Both have free plans that are enough for this app. Online:

- I sign in with my email address and password. Only accounts I create can sign in.
- There is no AI, because Vercel can't run Ollama: the tutor, quizzes and flashcards work in textbook mode. On my laptop, with the same Supabase settings in `.env`, I get the local AI and the same data.
- A free Supabase project pauses after a week without use. The app then says so; open supabase.com, choose the project and press **Restore**. Nothing is lost.
- The textbook PDFs are kept in a private Supabase Storage bucket, in blocks of 512 KB. The free plan includes 1 GB of files; all the books in the `textbooks` folder come to about 240 MB.

### 1. Set up Supabase and copy my data up (once)

1. Make a free account at [supabase.com](https://supabase.com) ("Continue with GitHub" is quickest). No need to create a project.
2. Make an access token at [supabase.com/dashboard/account/tokens](https://supabase.com/dashboard/account/tokens): **Generate new token**, any name, and copy it.
3. In this folder, run:

   ```
   npm run setup-supabase
   ```

   It asks for the token, then for the email address and password I want to sign in with (the token and password are hidden as I type). It then:
   - makes a free project called `my-teacher` in London, the nearest Supabase region to South Africa;
   - makes the tables, the textbook search, and the rules that keep each account's data private (from [`supabase/schema.sql`](supabase/schema.sql)), and checks they are all there;
   - turns off sign-ups, so nobody else can make an account;
   - writes `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` into `.env`;
   - makes my account;
   - copies my progress, module list, flashcards, tutor chats and the text of every textbook (about 7,600 pages, a few minutes).

   Running it again is safe: it skips whatever is already done.
4. Revoke the token on the same tokens page. It gives full control of my Supabase account and nothing needs it any more.

To copy the `data` folder up again later (books already online are skipped), run `npm run push-to-supabase -- --email me@example.com`.

<details><summary>Doing it by hand in the Supabase dashboard instead</summary>

1. Create a new project. Pick the region nearest to me.
2. Open **SQL Editor**, paste in all of `supabase/schema.sql` and press **Run**.
3. Under **Authentication > Users**, choose **Add user > Create new user**, enter my email address and a strong password, and tick **Auto Confirm User**.
4. Under **Authentication > Sign In / Providers**, turn off **Allow new users to sign up**.
5. Under **Project Settings > API Keys**, copy the project URL and the **publishable** key (it starts with `sb_publishable_`; older projects call it the `anon` key) into `.env` as `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Never use the `secret` or `service_role` key here.
6. Run `npm run push-to-supabase -- --email me@example.com`.

</details>

### Updating the database (chapters and the reader)

A project made before chapters and the reader needs a small, safe update: two new columns on the `books` table, and a private bucket for the PDFs with a rule that only my account can open my files. Until then the app works as before, but attaching a PDF says the database needs updating. Either:

- open the project in [supabase.com](https://supabase.com/dashboard), go to **SQL Editor > New query**, paste in all of [`supabase/schema.sql`](supabase/schema.sql) and press **Run** (it only adds what's missing); or
- make an access token as in step 2 above, run `npm run setup-supabase -- --skip-account --skip-data`, and revoke the token afterwards.

### 2. Using the online data on my laptop

With `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in `.env`, `start.bat` also uses the online data and asks me to sign in, so the laptop and the website always show the same progress, and on the laptop the tutor still has the local AI. To go back to the `data` folder, delete the two lines. The folder still holds what it had before the copy, without anything I did online since.

### 3. Put it on Vercel

1. The code is on GitHub at [Unsolvedstar/MyTeacher](https://github.com/Unsolvedstar/MyTeacher). `.gitignore` keeps out `.env`, the `data` folder and the `textbooks` folder.
2. Sign in to Vercel with GitHub, choose **Add New > Project** and import `MyTeacher`. Vercel recognises it as an Express app; `server.js` is the entry point.
3. Under **Environment Variables**, add `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` with the same values as in `.env`, then deploy.
4. `vercel.json` runs the server in London (`lhr1`), next to the Supabase project, so each request stays on one continent. If I made the Supabase project somewhere else, change it to the nearest [Vercel region](https://vercel.com/docs/regions).

Open the `vercel.app` address and sign in. To add a textbook online, use the module's **Textbooks** tab as usual: the browser reads the PDF and uploads its text in small parts.

## Using it from my phone

The online version above works anywhere. Without it: by default the app only accepts connections from this computer. To open it on my phone on the same Wi-Fi, add `HOST=0.0.0.0` to `.env`, restart, and open `http://<this computer's IP address>:3000` on the phone (find the IP with `ipconfig`). Anyone on that Wi-Fi could then open it too, so only do this on a home network.

## Installing it as an app

My Teacher can be installed (it is a progressive web app), so it gets an icon on the home screen, taskbar or Start menu and opens in its own window without the browser's address bar.

- **Android or Windows (Chrome or Edge):** open the online version and tap **Install My Teacher as an app** at the bottom of the page, or use the install icon in the address bar or **Install app** in the browser menu.
- **iPhone (Safari):** open the online version, tap **Share**, then **Add to Home Screen**.
- **The local version** at http://localhost:3000 installs the same way on this computer, but `start.bat` still has to be running when I open it.

## Studying offline

The app keeps a copy of my modules, plan, study log and flashcards on the device each time it loads them, so it opens with no connection too. A bar at the top says I'm offline and when the copy is from.

- **Works offline:** today's plan, the route map, flashcard reviews and adding cards, maths practice, the study timer and log, test dates and the module list, and reading any book I've kept for offline.
- **Needs a connection:** the tutor, quizzes, search, making cards from the textbook, and adding books.
- **Keeping a book for offline:** in a module's **Textbooks** tab, tap **Keep for offline** under the book while connected (it shows the size; maths books are 50 to 60 MB). **Don't keep offline** frees the space again. If the download stops, tapping it again carries on where it stopped.
- **Changes made offline** are saved on the device and sent when the connection is back. The bar at the top shows "Offline · changes kept on this device" until then. If I also studied on another device meanwhile, both sets of changes are kept: study minutes and practice counts are added together, ticked plan tasks stay ticked, and modules, dates and cards changed on either side are all kept. If the same setting was changed differently on both, the device that was offline wins.
- **Signing out** needs a connection, so nothing waiting to be sent is lost. It removes everything the app kept on that device, including books kept for offline.

If the app has never loaded my data on a device, it can't open offline there yet: it shows **Try again** instead of an empty screen, so nothing can be saved over my real data.

## Where things are stored

Without Supabase settings, everything stays in the `data` folder next to the app: progress, flashcards, chats, the text taken from each textbook, and each textbook's PDF (in `data/files`, in blocks). Back up that folder to keep my progress. Nothing leaves this computer.

With Supabase settings, the same things live in my Supabase project instead, readable only after signing in to my account; the PDFs are in a private Storage bucket. The sign-in is kept in a cookie the page's scripts can't read, and the Supabase keys stay on the server: the browser fetches PDF blocks through the app, never from Supabase directly. Each device I use also keeps its own copy of my data, and of any books I keep for offline, in the browser's storage so the app works offline (see [Studying offline](#studying-offline)). Signing out removes that copy.

## For developers

- `public/plan.js` builds the daily plan, including the chapters of each book (from the PDF's table of contents, with front and back matter left out) and the reading order. `public/books.js` reads a PDF's table of contents and opens a PDF kept in blocks with pdf.js's range transport, so only the blocks a page needs are downloaded. `public/practice.js` makes maths problems with lessons and worked solutions, and checks answers with math.js; `npm test` generates 300 problems per topic and checks every answer numerically.
- `server.js` starts the app locally and is the entry point on Vercel. `lib/app.js` holds the HTTP API. `lib/ai.js` talks to Ollama. `lib/offline.js` builds textbook-mode quizzes, cards and answers. `lib/search.js` is BM25 page search, `lib/pdf.js` extracts text with pdf.js (for the import script), and `lib/store.js` is the JSON file store.
- `lib/supabase.js` is the Supabase store with the same methods as the file store. It calls Supabase's REST and Storage APIs with plain `fetch`, as the signed-in user, so row level security applies; textbook search is the `search_pages` Postgres function, and PDFs are blocks under `books/<user id>/<book id>/<version>/` in Storage. `lib/auth.js` handles sign-in with HttpOnly cookies and refreshes tokens. The tables and security rules are in `supabase/schema.sql`.
- `scripts/vendor.mjs` copies KaTeX, math.js and pdf.js into `public/vendor` after `npm install`, because Vercel only serves the `public` folder. `scripts/setup-supabase.mjs` sets up the Supabase project through the Management API (project, schema, sign-up setting, keys, account), and `scripts/push-to-supabase.mjs` copies the `data` folder into Supabase.
- `public/` is the browser interface: plain HTML, CSS and JavaScript, with maths rendered by KaTeX.
- `public/sw.js` is the service worker that makes it installable. It fetches the page, scripts and libraries from the server first and falls back to its kept copy only when the server can't be reached, so a deploy shows up straight away. It never touches `/api`, and it also keeps pdf.js and the KaTeX fonts so the reader and maths work offline. Raise `VERSION` in it when changing what it keeps. `public/sync.js` keeps the offline copy in IndexedDB, merges changes (`mergeState`: a three-way merge where study minutes and practice counts add up, and lists with ids merge item by item) and lays unsent changes over fresh server data. Saving the state sends `{state, rev}`: if the state changed elsewhere since `rev`, the server answers 409 with the current state, and the page merges and sends again. Books kept for offline are in the browser cache `mt-books` (PDF blocks) or IndexedDB (text pages). `public/manifest.webmanifest` describes the app, and `npm run icons` (`scripts/icons.mjs`) redraws the icons in `public/icons`. On `localhost:3000` the worker stays registered in the browser; another project served on that port still gets the network first, but if it is down it would show My Teacher's kept page (remove the worker under DevTools > Application > Service workers).
- `npm test` runs end-to-end tests against a fake Ollama and with no AI at all, and runs the online version against a fake Supabase (`test/fake-supabase.js`).
- `scripts/import-book.mjs` adds books from PDF, EPUB, notebook, reStructuredText, Markdown or HTML files.
- `artifact/index.html` is the earlier single-page version that runs inside claude.ai.
