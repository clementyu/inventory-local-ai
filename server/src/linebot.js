/**
 * LINE webhook router with proper signature verification (express.raw before middleware).
 * Tries replyMessage first; on invalid/expired replyToken or errors, falls back to pushMessage.
 */
const line = require('@line/bot-sdk');
const express = require('express');
const logs = require('./logs');

function createLineRouter({ handleUserQuery }) {
  const router = express.Router();
  const config = {
    channelSecret: process.env.LINE_CHANNEL_SECRET || '',
    channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN || ''
  };

  router.get('/_health', (req, res) => {
    res.json({ ok: true, hasSecret: !!config.channelSecret, hasToken: !!config.channelAccessToken, ts: new Date().toISOString() });
  });

  if (!config.channelSecret || !config.channelAccessToken) {
    logs.warn('LINE disabled: missing credentials');
    router.post('/webhook', (req, res) => {
      logs.info('LINE webhook hit but disabled (missing credentials)');
      res.status(200).send('LINE disabled (missing credentials)');
    });
    return router;
  }

  const client = new line.Client(config);
  const middleware = line.middleware(config);
  const rawBody = express.raw({ type: '*/*' }); // keep raw for signature

  const REPLY_TOKEN_ZERO = '00000000000000000000000000000000';
  const getTargetId = (src) => src?.userId || src?.groupId || src?.roomId || null;

  router.post('/webhook', rawBody, middleware, async (req, res) => {
    const events = req.body?.events || [];
    logs.info('LINE webhook received', { eventsCount: events.length });

    await Promise.all(events.map(async (event) => {
      const startedAt = Date.now();
      let replyText = '';

      try {
        logs.info('LINE event', { type: event.type });

        if (event.type === 'message' && event.message?.type === 'text') {
          const q = event.message.text;
          logs.info('LINE text message', { text: q });

          const targetId = getTargetId(event.source);
          let replyToken = event.replyToken || '';
          const tokenLooksInvalid = !replyToken || replyToken === REPLY_TOKEN_ZERO;
          let doPush = tokenLooksInvalid;

          let reply = await handleUserQuery(q);
          replyText = typeof reply === 'string' ? reply : JSON.stringify(reply, null, 2);
          logs.info('LINE reply', { preview: replyText.slice(0, 120) });

          if (!doPush) {
            const elapsed = (Date.now() - startedAt) / 1000;
            if (elapsed > 45) {
              logs.warn('Reply skipped due to elapsed > 45s, will push instead', { elapsed });
              doPush = true;
            } else {
              try {
                await client.replyMessage(replyToken, { type: 'text', text: replyText.slice(0, 4999) });
                return;
              } catch (e) {
                const data = e?.originalError?.response?.data || e?.response?.data || null;
                const status = e?.response?.status;
                logs.error('replyMessage failed', { status, data, message: e.message });
                const bodyStr = JSON.stringify(data || {});
                const invalidToken = /invalid *reply *token/i.test(bodyStr) || /invalid *reply *token/i.test(e?.message || '');
                if (!invalidToken) logs.warn('replyMessage error, will push instead');
                doPush = true;
              }
            }
          }

          if (doPush) {
            if (!targetId) {
              logs.warn('No targetId for pushMessage; cannot deliver', { source: event.source });
              return;
            }
            try {
              logs.warn('Fallback to pushMessage', { targetId });
              await client.pushMessage(targetId, { type: 'text', text: replyText.slice(0, 4999) });
            } catch (pushErr) {
              const pdata = pushErr?.response?.data || null;
              const pstatus = pushErr?.response?.status;
              logs.error('pushMessage failed', { status: pstatus, data: pdata, message: pushErr.message });
            }
          }
        }
      } catch (e) {
        const data = e?.originalError?.response?.data || e?.response?.data || null;
        const status = e?.response?.status;
        const code = e?.code;
        logs.error('LINE handler error', { message: e.message, code, status, data });
      }
    }));

    res.status(200).end();
  });

  return router;
}
module.exports = { createLineRouter };
