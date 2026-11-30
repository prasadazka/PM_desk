import { config } from 'dotenv';

/**
 * Loads `.env` into `process.env` before anything else in the app is imported.
 *
 * `ConfigModule.forRoot()` also does this, but too late for any value read at
 * module scope — a `@Throttle(...)` argument, for example, is evaluated when
 * its controller file is first required, which happens while `AppModule`'s own
 * imports are still resolving. Without this, those reads silently fall back to
 * their defaults.
 *
 * Must stay the first import in `main.ts`, after `reflect-metadata`.
 */
config();
