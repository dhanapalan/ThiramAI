const { createClient } = require("redis");
const { REDIS_URL } = require("../config/env");

let publisher = null;
let subscriber = null;

async function getPublisher() {
  if (!publisher) {
    publisher = createClient({ url: REDIS_URL });
    publisher.on("error", (err) => console.error("Redis pub error", err));
    await publisher.connect();
  }
  return publisher;
}

async function getSubscriber() {
  if (!subscriber) {
    subscriber = createClient({ url: REDIS_URL });
    subscriber.on("error", (err) => console.error("Redis sub error", err));
    await subscriber.connect();
  }
  return subscriber;
}

/** Publish an event to a channel */
async function publish(channel, data) {
  const pub = await getPublisher();
  await pub.publish(channel, JSON.stringify(data));
}

/** Subscribe to an event channel */
async function subscribe(channel, handler) {
  const sub = await getSubscriber();
  await sub.subscribe(channel, (message) => {
    try {
      handler(JSON.parse(message));
    } catch (err) {
      console.error(`Event handler error on ${channel}:`, err);
    }
  });
}

module.exports = { publish, subscribe };
