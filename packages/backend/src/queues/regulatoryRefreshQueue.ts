/**
 * The regulatory knowledge base's six-monthly refresh (Logan Pacey's spec section 4).
 *
 * Once a day, every document whose next check is due (six months after its last check, or now if
 * it was flagged because a law is known to change) is fetched again and compared; a change is
 * stored and logged (services/regulatory/regulatoryStore). Bull keeps a single repeatable job
 * however many instances start.
 */
import Bull, { Queue } from 'bull';
import config from '../config';
import { loggingService } from '../services/loggingService';
import { refreshDue } from '../services/regulatory/regulatoryStore';

const DAILY_AT_04_UTC = '0 4 * * *';

let queue: Queue | null = null;
const redisUrl = config.redis?.url;

if (redisUrl) {
  try {
    queue = new Bull('regulatory-refresh', redisUrl, {
      defaultJobOptions: { attempts: 1, removeOnComplete: 30, removeOnFail: 30 },
    });
    queue.process(async () => refreshDue());
    queue
      .add({}, { repeat: { cron: DAILY_AT_04_UTC, tz: 'UTC' }, jobId: 'regulatory-refresh-daily' })
      .catch((error) =>
        loggingService.warn('Regulatory refresh could not be scheduled', { error })
      );
    queue.on('failed', (_job, error) =>
      loggingService.error('Regulatory refresh failed', { error: error.message })
    );
  } catch (error) {
    loggingService.warn('Regulatory refresh queue not started', { error: String(error) });
    queue = null;
  }
}

export async function closeRegulatoryRefreshQueue(): Promise<void> {
  if (queue) await queue.close();
}
