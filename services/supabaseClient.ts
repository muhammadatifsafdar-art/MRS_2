
import { createClient } from '@supabase/supabase-js';

/**
 * LIVE CONFIGURATION
 * 
 * Your project is now connected to the Supabase cloud.
 * Real-time synchronization and secure authentication are active.
 */

const SUPABASE_URL: string = 'https://ejhffjcmyqxcepmyhteq.supabase.co'; 
const SUPABASE_ANON_KEY: string = 'sb_publishable_3TpPo-YqdfqwpxkEtsM61A_2P-mcSDt';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

/**
 * Logic to check if we are in Mock (Sandbox) or Cloud (Live) mode.
 * The app automatically detects that keys have been provided.
 */
export const isSupabaseConfigured = (): boolean => {
  const isPlaceholderUrl = 
    SUPABASE_URL.includes('your-actual-project-id') || 
    SUPABASE_URL.includes('your-project-url') ||
    SUPABASE_URL === '';
    
  const isPlaceholderKey = 
    SUPABASE_ANON_KEY.includes('your-actual-public-anon-key') || 
    SUPABASE_ANON_KEY.includes('your-anon-key') ||
    SUPABASE_ANON_KEY === '';
  
  return !isPlaceholderUrl && !isPlaceholderKey && SUPABASE_URL.startsWith('https://');
};
