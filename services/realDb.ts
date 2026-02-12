
import { supabase, isSupabaseConfigured } from './supabaseClient';
import { Requisition, User, UserRole } from '../types';

export const realDb = {
  // Authentication
  signUp: async (email: string, password: string, name: string, role: UserRole) => {
    if (!isSupabaseConfigured()) throw new Error("Supabase is not configured. Please add credentials.");
    
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: name, role: role },
        emailRedirectTo: window.location.origin
      }
    });
    if (error) throw error;
    return data;
  },

  signIn: async (email: string, password: string) => {
    if (!isSupabaseConfigured()) throw new Error("Supabase is not configured.");
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  },

  resetPassword: async (email: string) => {
    if (!isSupabaseConfigured()) throw new Error("Supabase is not configured.");
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin
    });
    if (error) throw error;
  },

  signOut: async () => {
    await supabase.auth.signOut();
  },

  // Database Operations
  fetchRequisitions: async () => {
    if (!isSupabaseConfigured()) return [];
    const { data, error } = await supabase
      .from('requisitions')
      .select('*')
      .order('timestamp', { ascending: false });
    if (error) throw error;
    return data as Requisition[];
  },

  saveRequisition: async (req: Requisition) => {
    if (!isSupabaseConfigured()) return;
    const { error } = await supabase
      .from('requisitions')
      .upsert(req);
    if (error) throw error;
  },

  // Real-time Subscription
  subscribeToRequisitions: (callback: (payload: any) => void) => {
    if (!isSupabaseConfigured()) return null;
    return supabase
      .channel('public:requisitions')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'requisitions' }, callback)
      .subscribe();
  }
};
