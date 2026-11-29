export type Profile = {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  full_name: string | null;
  phone: string | null;
  age: number | null;
  gender: string | null;
  allow_use_data: boolean;
  is_super_admin: boolean;
  dual_ml_compare: boolean;
  bypass_sensor_filters: boolean;
  profile_complete: boolean;
  created_at: string;
  updated_at: string;
};

export type FirmwareRelease = {
  id: string;
  version: string;
  notes: string | null;
  download_url: string;
  file_size: number | null;
  sha256: string | null;
  active: boolean;
  created_at: string;
  created_by: string | null;
};

export type MlFeatureWindow = {
  id: number;
  user_id: string;
  captured_at: string;
  features: Record<string, unknown> | unknown[];
  label: number;
  label_text: string;
  probability: number | null;
  source: 'device' | 'phone';
  model_version: string | null;
  device_fw: string | null;
  created_at: string;
};
