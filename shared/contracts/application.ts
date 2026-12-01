export type ApplicationPlatform = 'android' | 'web' | 'windows';
export type ApplicationStatus = 'development' | 'testing' | 'active' | 'maintenance' | 'disabled' | 'archived';
export type ApplicationCategory = 'games' | 'productivity' | 'utilities' | 'finance' | 'ai' | 'entertainment' | 'education' | 'other';

export interface ApplicationManifest {
  appId: string;
  name: string;
  slug: string;
  description: string;
  category: ApplicationCategory;
  platforms: ApplicationPlatform[];
  integrationVersion: string;
  capabilities: string[];
  permissions: string[];
  navigation: Array<{ label: string; path: string; capability: string }>;
}

export interface ApplicationHealth { status: 'connected' | 'disconnected' | 'unconfigured'; checkedAt?: string; message?: string }
