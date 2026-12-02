'use server';

import { revalidatePath } from 'next/cache';
import { createHash } from 'crypto';
import { requireSuperAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export type ModelActionState = { ok: boolean; message: string };

const FEATURE_ORDER =
  'EDA_Mean|EDA_Std|TEMP_Mean|TEMP_Std|ACC_Mean|ACC_Std|ACC_Magnitude_Mean|ACC_Magnitude_Std|HR_Est_BPM|HRV_RMSSD_Est_ms|HRV_SDNN_Est_ms';

function sha256(buf: Buffer) {
  return createHash('sha256').update(buf).digest('hex');
}

function validateMobileJson(bytes: Buffer): { ok: true } | { ok: false; message: string } {
  let parsed: any;
  try {
    parsed = JSON.parse(bytes.toString('utf8'));
  } catch {
    return { ok: false, message: 'Mobile model must be valid JSON' };
  }
  if (!parsed?.treeCount || !Array.isArray(parsed.featureNames)) {
    return { ok: false, message: 'JSON missing treeCount / featureNames' };
  }
  if (parsed.featureNames.length !== 11) {
    return { ok: false, message: 'JSON must declare exactly 11 features' };
  }
  if (parsed.featureNames.join('|') !== FEATURE_ORDER) {
    return { ok: false, message: 'JSON featureNames do not match RF11 order' };
  }
  if (!Array.isArray(parsed.treeOffsets) || parsed.treeOffsets.length !== parsed.treeCount + 1) {
    return { ok: false, message: 'JSON treeOffsets length invalid' };
  }
  return { ok: true };
}

function validateHeader(bytes: Buffer): { ok: true } | { ok: false; message: string } {
  const text = bytes.toString('utf8');
  if (!text.includes('namespace StressCareRF') && !text.includes('StressCareRF')) {
    return { ok: false, message: '.h must contain StressCareRF namespace' };
  }
  if (!/TREE_COUNT\s*=\s*\d+/.test(text)) {
    return { ok: false, message: '.h missing TREE_COUNT' };
  }
  return { ok: true };
}

export async function publishModelRelease(
  _prev: ModelActionState,
  formData: FormData
): Promise<ModelActionState> {
  const { userId } = await requireSuperAdmin();
  const supabase = await createClient();

  const version = String(formData.get('version') || '').trim();
  const changelog = String(formData.get('changelog') || '').trim() || null;
  const asDraft = String(formData.get('as_draft') || '') === '1';
  const jsonFile = formData.get('mobile_json');
  const headerFile = formData.get('esp32_header');
  const binFile = formData.get('firmware_bin');

  if (!version) return { ok: false, message: 'Version is required' };
  if (!(jsonFile instanceof File) || jsonFile.size === 0) {
    return { ok: false, message: 'Mobile RF JSON is required' };
  }
  if (!(headerFile instanceof File) || headerFile.size === 0) {
    return { ok: false, message: 'ESP32 StressCare_RF_Model.h is required' };
  }

  const jsonBytes = Buffer.from(await jsonFile.arrayBuffer());
  const headerBytes = Buffer.from(await headerFile.arrayBuffer());
  const jsonCheck = validateMobileJson(jsonBytes);
  if (!jsonCheck.ok) return jsonCheck;
  const headerCheck = validateHeader(headerBytes);
  if (!headerCheck.ok) return headerCheck;

  const hasBin = binFile instanceof File && binFile.size > 0;
  if (!asDraft && !hasBin) {
    return {
      ok: false,
      message: 'Band software (.bin) is required to publish for users (or save as draft)',
    };
  }

  const safeVersion = version.replace(/[^a-zA-Z0-9._-]/g, '_');
  const stamp = Date.now();
  const jsonPath = `${safeVersion}/${stamp}_mobile.json`;
  const headerPath = `${safeVersion}/${stamp}_model.h`;

  const { error: jsonUpErr } = await supabase.storage.from('models').upload(jsonPath, jsonBytes, {
    contentType: 'application/json',
    upsert: true,
  });
  if (jsonUpErr) return { ok: false, message: `JSON upload failed: ${jsonUpErr.message}` };

  const { error: hdrUpErr } = await supabase.storage.from('models').upload(headerPath, headerBytes, {
    contentType: 'text/plain',
    upsert: true,
  });
  if (hdrUpErr) return { ok: false, message: `.h upload failed: ${hdrUpErr.message}` };

  const { data: jsonPub } = supabase.storage.from('models').getPublicUrl(jsonPath);
  const mobileSha = sha256(jsonBytes);
  const headerSha = sha256(headerBytes);

  let firmwareBinPath: string | null = null;
  let firmwareBinSha: string | null = null;
  let firmwareDownloadUrl: string | null = null;

  if (hasBin) {
    const binBytes = Buffer.from(await (binFile as File).arrayBuffer());
    firmwareBinSha = sha256(binBytes);
    firmwareBinPath = `${safeVersion}/${stamp}.bin`;
    const { error: binUpErr } = await supabase.storage.from('firmware').upload(firmwareBinPath, binBytes, {
      contentType: 'application/octet-stream',
      upsert: true,
    });
    if (binUpErr) return { ok: false, message: `.bin upload failed: ${binUpErr.message}` };
    const { data: binPub } = supabase.storage.from('firmware').getPublicUrl(firmwareBinPath);
    firmwareDownloadUrl = binPub.publicUrl;

    // Keep firmware_releases in sync for existing phone download helpers
    await supabase.from('firmware_releases').update({ active: false }).eq('active', true);
    await supabase.from('firmware_releases').insert({
      version,
      notes: changelog ? `Paired with model ${version}: ${changelog}` : `Paired with model ${version}`,
      download_url: firmwareDownloadUrl,
      file_size: binBytes.length,
      sha256: firmwareBinSha,
      active: !asDraft,
      created_by: userId,
    });
  }

  const status = asDraft || !hasBin ? 'draft' : 'published';
  const makeActive = status === 'published';

  if (makeActive) {
    await supabase.from('model_releases').update({ active: false, status: 'deprecated' }).eq('active', true);
  }

  const { error: insertError } = await supabase.from('model_releases').insert({
    version,
    status,
    changelog,
    mobile_model_path: jsonPath,
    mobile_model_sha256: mobileSha,
    mobile_download_url: jsonPub.publicUrl,
    esp32_header_path: headerPath,
    esp32_header_sha256: headerSha,
    firmware_bin_path: firmwareBinPath,
    firmware_bin_sha256: firmwareBinSha,
    firmware_download_url: firmwareDownloadUrl,
    feature_schema_version: '1.0',
    parity_status: 'not_run',
    active: makeActive,
    published_at: makeActive ? new Date().toISOString() : null,
    created_by: userId,
  });

  if (insertError) {
    return { ok: false, message: `Publish failed: ${insertError.message}` };
  }

  revalidatePath('/models');
  revalidatePath('/firmware');
  revalidatePath('/');
  return {
    ok: true,
    message: makeActive
      ? `Published model ${version} for users (phone JSON + band .bin)`
      : `Saved draft ${version} (add .bin later to publish)`,
  };
}
