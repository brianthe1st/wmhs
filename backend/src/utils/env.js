const path = require('path');
const dotenv = require('dotenv');

let loaded = false;

/**
 * Load environment variables without mixing local development and production configs.
 * - If DOTENV_CONFIG_PATH is set, load only that explicit env file.
 * - In production (NODE_ENV=production), rely on host environment variables (e.g. Render).
 * - In local development, load .env from cwd, backend/, and repo root.
 */
function loadEnv() {
  if (loaded) return;
  loaded = true;

  if (process.env.DOTENV_CONFIG_PATH) {
    dotenv.config({ path: path.resolve(process.cwd(), process.env.DOTENV_CONFIG_PATH) });
    return;
  }

  if (process.env.NODE_ENV === 'production') {
    return;
  }

  dotenv.config();
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
  dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
}

module.exports = { loadEnv };
