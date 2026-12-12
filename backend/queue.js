const { Queue } = require('bullmq');

const connection = { host: '127.0.0.1', port: 6379, password: process.env.REDIS_PASSWORD };
const deployQueue = new Queue('deploys', { connection });

module.exports = { deployQueue, connection };