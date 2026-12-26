import dotenv from 'dotenv';
import { createApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';

// Không có tệp .env cũng không sao; biến môi trường sẵn có luôn được ưu tiên.
dotenv.config({ quiet: true });

let config;
try {
  config = loadConfig(process.env);
} catch (error) {
  if (!(error instanceof ConfigError)) throw error;
  console.error(error.message);
  process.exit(1);
}

const server = createApp(config).listen(config.port, '0.0.0.0', (error) => {
  if (error) {
    console.error(`Không mở được cổng ${config.port}: ${error.code}`);
    process.exit(1);
  }
  console.log(`Đang nghe 0.0.0.0:${config.port}, địa chỉ công khai ${config.baseUrl}`);
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}
