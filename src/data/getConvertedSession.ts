import { APP_ENV, APP_VERSION } from '@/src/constants';
import { getApplication } from './queries';
import { buildExportableSession } from './exportableSession';

export function formatExportableSession(session: any = {}, opts: any = {}) {
  return new Promise((resolve, reject) => {
    (async () => {
      try {
        const { showConfidential } = opts;
        const application = opts.application || await getApplication();

        resolve(buildExportableSession(session, {
          showConfidential,
          application,
          appVersion: APP_VERSION,
          appEnv: APP_ENV,
        }));
      } catch (e) {
        reject(e);
      }
    })();
  });
}
