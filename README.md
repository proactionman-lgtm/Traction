# ProAction Traction

ProAction's own EOS board: weekly scorecard, quarterly rocks, to-dos, issues and a timed Level 10 meeting runner, with one board for the leadership L10 and one for the sales L10.

- **Hosting:** GitHub Pages serves `index.html` from the `main` branch.
- **Data:** a Supabase database. Only email addresses on the board's allow list can sign in, and each person sees only the boards they're listed on.
- **Sign-in:** an emailed link or code. There are no passwords.
- **Settings:** `config.js` holds the Supabase project address and its publishable key. Both are meant to be public, because the data is protected by sign-in and row-level security. Never commit the secret (service_role) key.

The database setup script and the allow list are kept outside this repository, so no email addresses are published here.
