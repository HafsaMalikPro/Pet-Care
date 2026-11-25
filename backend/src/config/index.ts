import { appConfig } from './app.config';
import { authConfig } from './auth.config';
import { databaseConfig } from './database.config';
import { integrationsConfig } from './integrations.config';
import { redisConfig } from './redis.config';
import { storageConfig } from './storage.config';

export const configLoaders = [appConfig, authConfig, databaseConfig, redisConfig, storageConfig, integrationsConfig];
export { appConfig, authConfig, databaseConfig, redisConfig, storageConfig, integrationsConfig };
