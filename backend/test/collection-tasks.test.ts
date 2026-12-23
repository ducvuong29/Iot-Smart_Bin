import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isOnCampus } from '../../web/lib/campus-boundary.mts';
import { MAX_PHOTO_BYTES, proofPhoto } from '../src/collection-tasks.ts';

test('phạm vi thu gom gồm khu giảng đường, thư viện và ký túc xá HUST', () => {
  assert.equal(isOnCampus(21.0048, 105.8431), true);
  assert.equal(isOnCampus(21.004485, 105.844088), true);
  assert.equal(isOnCampus(21.005627, 105.847542), true);
  assert.equal(isOnCampus(21.0055, 105.8406), false);
  assert.equal(isOnCampus(21.0279, 105.8521), false);
  assert.equal(isOnCampus(null, 105.844088), false);
});

test('minh chứng yêu cầu JPEG mã hóa base64 và giới hạn kích thước mỗi ảnh', () => {
  const jpeg = (size: number) => {
    const bytes = Buffer.alloc(size);
    bytes.set([255, 216, 255, 224]);
    bytes.set([255, 217], size - 2);
    return bytes;
  };

  const valid = jpeg(MAX_PHOTO_BYTES);
  assert.deepEqual(proofPhoto(valid.toString('base64')), valid);
  assert.equal(proofPhoto(jpeg(MAX_PHOTO_BYTES + 1).toString('base64')), null);
  assert.equal(proofPhoto('%%%%'), null);
  assert.equal(proofPhoto(Buffer.from('<svg>file</svg>').toString('base64')), null);
  assert.equal(proofPhoto(valid.subarray(0, -2).toString('base64')), null);
});
