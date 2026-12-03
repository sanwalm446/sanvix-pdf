import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWhatsAppConfirmationUrl,
  detectShareCapabilities,
  filePayloadToFile,
  shareFileWithNavigator,
  type ShareableFilePayload,
} from './shareLogic';

const SAMPLE_PAYLOAD: ShareableFilePayload = {
  filename: 'sanvix-sample.pdf',
  mimeType: 'application/pdf',
  bytes: new Uint8Array([37, 80, 68, 70, 45]),
  sourceLabel: 'Compress PDF',
};

test('detectShareCapabilities reports unsupported when navigator.share is absent', () => {
  assert.deepEqual(detectShareCapabilities(undefined, SAMPLE_PAYLOAD), {
    hasNavigatorShare: false,
    canShareFiles: false,
  });
  assert.deepEqual(detectShareCapabilities({}, SAMPLE_PAYLOAD), {
    hasNavigatorShare: false,
    canShareFiles: false,
  });
});

test('detectShareCapabilities checks canShare({ files }) cleanly', () => {
  const supported = detectShareCapabilities(
    {
      share: async () => {},
      canShare: (data) => Array.isArray(data?.files) && data.files.length === 1,
    },
    SAMPLE_PAYLOAD
  );
  assert.deepEqual(supported, { hasNavigatorShare: true, canShareFiles: true });

  const notSupported = detectShareCapabilities(
    {
      share: async () => {},
      canShare: () => false,
    },
    SAMPLE_PAYLOAD
  );
  assert.deepEqual(notSupported, { hasNavigatorShare: true, canShareFiles: false });
});

test('shareFileWithNavigator handles success, cancellation, permission error, and unsupported states', async () => {
  let sharedArgs: ShareData | undefined;
  const okRes = await shareFileWithNavigator(
    SAMPLE_PAYLOAD,
    { title: 'Invoice', text: 'Please check' },
    {
      canShare: () => true,
      share: async (data) => {
        sharedArgs = data;
      },
    }
  );
  assert.equal(okRes.status, 'shared');
  assert.equal(sharedArgs?.files?.[0]?.name, 'sanvix-sample.pdf');
  assert.equal(sharedArgs?.title, 'Invoice');

  const cancelledRes = await shareFileWithNavigator(
    SAMPLE_PAYLOAD,
    {},
    {
      canShare: () => true,
      share: async () => {
        const err = new Error('Share canceled');
        err.name = 'AbortError';
        throw err;
      },
    }
  );
  assert.equal(cancelledRes.status, 'cancelled');

  const blockedRes = await shareFileWithNavigator(
    SAMPLE_PAYLOAD,
    {},
    {
      canShare: () => true,
      share: async () => {
        const err = new Error('Permission denied');
        err.name = 'NotAllowedError';
        throw err;
      },
    }
  );
  assert.equal(blockedRes.status, 'failed');

  const unsupportedRes = await shareFileWithNavigator(SAMPLE_PAYLOAD, {}, undefined);
  assert.equal(unsupportedRes.status, 'unsupported');
});

test('filePayloadToFile preserves filename and bytes', async () => {
  const file = filePayloadToFile(SAMPLE_PAYLOAD);
  assert.equal(file.name, 'sanvix-sample.pdf');
  assert.equal(file.type, 'application/pdf');
  assert.equal(file.size, 5);
});

test('buildWhatsAppConfirmationUrl formats recipient digits and note safely', () => {
  const withRecipient = buildWhatsAppConfirmationUrl('report.pdf', 'Here is report', '+92 300-1234567');
  assert.ok(withRecipient.startsWith('https://wa.me/923001234567?text='));
  assert.ok(decodeURIComponent(withRecipient).includes('Here is report — File: report.pdf'));

  const generic = buildWhatsAppConfirmationUrl('report.pdf', '', '123');
  assert.ok(generic.startsWith('https://wa.me/?text='));
});
