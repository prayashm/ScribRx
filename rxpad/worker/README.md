# ScribRx AI Worker

Lets doctors use the app without their own API key. It runs one fixed task, parsing a
prescription, on a zero-retention model, with daily limits.

## Spending limits

1. **OpenRouter key limit, the hard cap:** create a key used only by this Worker and
   give it a daily credit limit. A request already running can slightly overshoot it.
2. **`GLOBAL_DAILY_LIMIT`:** AI requests per day across everyone.
3. **`IP_DAILY_LIMIT`:** AI requests per day per IP address.

The origin check stops other websites from using the Worker from a browser, but scripts
can fake an origin. Until sign-in exists, these limits are what protect you.

## Deploy

1. In OpenRouter's privacy settings, choose **ZDR only**.
2. Update `MODEL`, `ENDPOINTS`, and `ALLOWED_ORIGINS` in `wrangler.toml`.
3. From this folder, set the secrets and deploy:

   ```bash
   npx wrangler secret put OPENROUTER_API_KEY
   npx wrangler secret put IP_HASH_SALT
   npx wrangler deploy
   ```

4. Set `VITE_AI_PROXY_URL` to the Worker's URL in `rxpad/.env.production`. Cloudflare Pages builds the site from `main` on every push.

## Privacy

Don't add logging of request bodies, and don't turn on Workers Logs or AI Gateway logging
here. Zero retention is a promise from the model host, and OpenRouter keeps request
metadata, so check both against your obligations for patient data.
