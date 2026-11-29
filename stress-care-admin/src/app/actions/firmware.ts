'use server';

import { revalidatePath } from 'next/cache';
import { createHash } from 'crypto';
import { requireSuperAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export type FirmwareActionState = { ok: boolean; message: string };

export async function publishFirmware(
  _prev: FirmwareActionState,
  formData: FormData
): Promise<FirmwareActionState> {
  const { userId } = await requireSuperAdmin();
  const supabase = await createClient();

  const version = String(formData.get('version') || '').trim();
  const notes = String(formData.get('notes') || '').trim() || null;
  const file = formData.get('file');

  if (!version) return { ok: false, message: 'Version is required' };
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, message: 'Firmware .bin file is required' };
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const safeVersion = version.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `${safeVersion}/${Date.now()}.bin`;

  const { error: uploadError } = await supabase.storage
    .from('firmware')
    .upload(path, bytes, {
      contentType: 'application/octet-stream',
      upsert: true,
    });

  if (uploadError) {
    return { ok: false, message: `Upload failed: ${uploadError.message}` };
  }

  const { data: pub } = supabase.storage.from('firmware').getPublicUrl(path);
  const downloadUrl = pub.publicUrl;

  await supabase.from('firmware_releases').update({ active: false }).eq('active', true);

  const { error: insertError } = await supabase.from('firmware_releases').insert({
    version,
    notes,
    download_url: downloadUrl,
    file_size: bytes.length,
    sha256,
    active: true,
    created_by: userId,
  });

  if (insertError) {
    return { ok: false, message: `Publish failed: ${insertError.message}` };
  }

  revalidatePath('/firmware');
  revalidatePath('/');
  return { ok: true, message: `Published ${version} as active` };
}

export async function setActiveRelease(releaseId: string): Promise<FirmwareActionState> {
  await requireSuperAdmin();
  const supabase = await createClient();

  await supabase.from('firmware_releases').update({ active: false }).eq('active', true);
  const { error } = await supabase
    .from('firmware_releases')
    .update({ active: true })
    .eq('id', releaseId);

  if (error) return { ok: false, message: error.message };

  revalidatePath('/firmware');
  revalidatePath('/');
  return { ok: true, message: 'Active release updated' };
}
