import { getDatabase } from "../../database/connection";
import { NotFoundError } from "../../utils/errors";
import { stopRunningEntry, type TimeEntry } from "../lib/stop-running";

/**
 * Stop the user's running timer. The duration is computed from the stored
 * start and the server's clock; nothing on the input is read for it.
 *
 * No permission is required beyond owning the timer: someone whose access
 * was removed while a timer ran must still be able to stop it.
 *
 * `options.now` is a test seam, never exposed over HTTP.
 */
async function stopTimer(
  input: { userId: string },
  options: { now?: Date } = {},
): Promise<TimeEntry> {
  const now = options.now ?? new Date();
  const stopped = await getDatabase().transaction((tx) =>
    stopRunningEntry(tx, input.userId, now),
  );
  if (!stopped) throw new NotFoundError("Running timer");
  return stopped;
}

export default stopTimer;
