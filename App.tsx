import React, { useState, useEffect, useMemo } from 'react';
import { Requisition, RequisitionStatus, UserRole, RequisitionItem, ItemStatus, User, Metric } from './types';
import { auditRequisition, chatWithAuditor } from './services/geminiService';
import { realDb } from './services/realDb';
import { isSupabaseConfigured, supabase } from './services/supabaseClient';
import { mockDb } from './services/mockDb';
import StackVisualization from './components/StackVisualization';

type ViewMode = 'manifests' | 'dashboard';

const App: React.FC = () => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [requisitions, setRequisitions] = useState<Requisition[]>([]);
  const [selectedReq, setSelectedReq] = useState<Requisition | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('dashboard');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showNewReqModal, setShowNewReqModal] = useState(false);
  const [isCloudActive, setIsCloudActive] = useState(isSupabaseConfigured());
  
  // AI Chat State
  const [showAiChat, setShowAiChat] = useState(false);
  const [aiQuestion, setAiQuestion] = useState('');
  const [chatLog, setChatLog] = useState<{role: 'user' | 'ai', text: string}[]>([]);
  const [isAiThinking, setIsAiThinking] = useState(false);

  useEffect(() => {
    const init = async () => {
      const active = isSupabaseConfigured();
      setIsCloudActive(active);

      if (active) {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          setCurrentUser({
            name: session.user.user_metadata.full_name,
            email: session.user.email || '',
            role: session.user.user_metadata.role as UserRole,
            isVerified: !!session.user.confirmed_at
          });
        }

        try {
          const data = await realDb.fetchRequisitions();
          setRequisitions(data);

          const subscription = realDb.subscribeToRequisitions((payload) => {
            if (payload.eventType === 'INSERT') {
              setRequisitions(prev => [payload.new as Requisition, ...prev]);
            } else if (payload.eventType === 'UPDATE') {
              setRequisitions(prev => prev.map(r => r.id === payload.new.id ? (payload.new as Requisition) : r));
              setSelectedReq(current => current?.id === payload.new.id ? (payload.new as Requisition) : current);
            } else if (payload.eventType === 'DELETE') {
              setRequisitions(prev => prev.filter(r => r.id !== payload.old.id));
              setSelectedReq(current => current?.id === payload.old.id ? null : current);
            }
          });

          return () => { subscription?.unsubscribe(); };
        } catch (e: any) {
          console.error("Supabase Connectivity Error:", e);
        }
      } else {
        const savedSession = localStorage.getItem('matflow_session');
        if (savedSession) setCurrentUser(JSON.parse(savedSession));
        setRequisitions(mockDb.getRequisitions());
      }
    };
    init();
  }, [isCloudActive]);

  // Analytics Memo
  const stats = useMemo(() => {
    const total = requisitions.length;
    const completed = requisitions.filter(r => r.status === 'COMPLETED').length;
    const pending = requisitions.filter(r => r.status !== 'COMPLETED' && r.status !== 'REJECTED').length;
    const metrics: Metric[] = [
      { name: 'Velocity', value: total > 0 ? (completed / total) * 100 : 0 },
      { name: 'Accuracy', value: 85 },
      { name: 'Cloud Sync', value: isCloudActive ? 100 : 20 },
      { name: 'Audit Coverage', value: requisitions.filter(r => r.aiAuditSummary).length / (total || 1) * 100 },
      { name: 'Turnaround', value: 72 }
    ];
    return { total, completed, pending, metrics };
  }, [requisitions, isCloudActive]);

  const handleLogin = (user: User) => {
    setCurrentUser(user);
    if (!isCloudActive) localStorage.setItem('matflow_session', JSON.stringify(user));
  };

  const handleLogout = async () => {
    if (isCloudActive) await realDb.signOut();
    setCurrentUser(null);
    localStorage.removeItem('matflow_session');
    setSelectedReq(null);
  };

  const updateStatus = async (id: string, newStatus: RequisitionStatus, updates: Partial<Requisition> = {}) => {
    setSaving(true);
    const updatedReq = requisitions.find(r => r.id === id);
    if (!updatedReq) return;
    const nextReq = { ...updatedReq, status: newStatus, ...updates };
    try {
      if (isCloudActive) await realDb.saveRequisition(nextReq);
      else {
        mockDb.saveRequisition(nextReq);
        setRequisitions(prev => prev.map(r => r.id === id ? nextReq : r));
      }
      if (selectedReq?.id === id) setSelectedReq(nextReq);
    } catch (err: any) { alert("Sync Error: " + err.message); }
    finally { setSaving(false); }
  };

  const updateItemStatus = async (reqId: string, itemId: string, newStatus: ItemStatus) => {
    const parentReq = requisitions.find(r => r.id === reqId);
    if (!parentReq) return;
    const nextItems = parentReq.items.map(it => it.id === itemId ? { ...it, status: newStatus } : it);
    const nextReq = { ...parentReq, items: nextItems };
    if (isCloudActive) await realDb.saveRequisition(nextReq);
    else {
      mockDb.saveRequisition(nextReq);
      setRequisitions(prev => prev.map(r => r.id === reqId ? nextReq : r));
    }
    if (selectedReq?.id === reqId) setSelectedReq(nextReq);
  };

  const handleAudit = async (req: Requisition) => {
    setLoading(true);
    const summary = await auditRequisition(req);
    await updateStatus(req.id, req.status, { aiAuditSummary: summary });
    setLoading(false);
  };

  const handleAiAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiQuestion.trim() || !selectedReq) return;
    const q = aiQuestion;
    setAiQuestion('');
    setChatLog(prev => [...prev, {role: 'user', text: q}]);
    setIsAiThinking(true);
    try {
      const answer = await chatWithAuditor(selectedReq, q, []);
      setChatLog(prev => [...prev, {role: 'ai', text: answer || 'I am unable to process that at the moment.'}]);
    } catch (err) {
      setChatLog(prev => [...prev, {role: 'ai', text: 'Connection to AI Hub lost.'}]);
    } finally {
      setIsAiThinking(false);
    }
  };

  const handleCreateReq = async (title: string, items: RequisitionItem[]) => {
    const newReq: Requisition = {
      id: `REQ-${Math.floor(1000 + Math.random() * 9000)}`,
      title,
      requestor: currentUser?.name || 'Anonymous',
      engineer: 'Project Controller',
      timestamp: new Date().toLocaleString(),
      status: 'ENGINEER_APPROVAL_PENDING',
      items
    };
    try {
      if (isCloudActive) await realDb.saveRequisition(newReq);
      else {
        mockDb.saveRequisition(newReq);
        setRequisitions([newReq, ...requisitions]);
      }
      setShowNewReqModal(false);
      setSelectedReq(newReq);
      setViewMode('manifests');
    } catch (err: any) { alert("Creation Failed: " + err.message); }
  };

  if (!currentUser) return <AuthScreen onLogin={handleLogin} />;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans flex flex-col">
      {/* Navigation */}
      <nav className="bg-slate-900 text-white p-4 sticky top-0 z-50 shadow-2xl border-b border-white/5">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-8">
            <div className="flex items-center gap-4 group cursor-pointer" onClick={() => {setSelectedReq(null); setViewMode('dashboard');}}>
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-lg transition-all duration-700 ${isCloudActive ? 'bg-indigo-500 shadow-indigo-500/30' : 'bg-orange-500 shadow-orange-500/30'}`}>
                <i className={`fa-solid ${isCloudActive ? 'fa-bolt-lightning' : 'fa-box-open'} text-xl`}></i>
              </div>
              <div className="hidden md:block">
                <h1 className="text-2xl font-black tracking-tighter leading-none">MatFlow<span className="text-orange-400">Pro</span></h1>
                <p className="text-[8px] font-black uppercase tracking-[0.2em] text-slate-400 mt-1">{isCloudActive ? 'Enterprise Cloud' : 'Sandbox Node'}</p>
              </div>
            </div>
            
            <div className="hidden lg:flex items-center gap-2 bg-white/5 p-1 rounded-xl">
               <button onClick={() => setViewMode('dashboard')} className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all ${viewMode === 'dashboard' ? 'bg-white text-slate-900 shadow-md' : 'text-slate-400 hover:text-white'}`}>Command Center</button>
               <button onClick={() => setViewMode('manifests')} className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all ${viewMode === 'manifests' ? 'bg-white text-slate-900 shadow-md' : 'text-slate-400 hover:text-white'}`}>Manifests</button>
            </div>
          </div>

          <div className="flex items-center gap-5">
            <div className="hidden sm:flex flex-col items-end leading-none">
              <span className="text-[10px] font-black text-orange-400 uppercase tracking-widest mb-1">{currentUser.role}</span>
              <span className="text-sm font-bold opacity-90">{currentUser.name}</span>
            </div>
            <button onClick={handleLogout} className="w-10 h-10 rounded-xl bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white transition-all flex items-center justify-center group">
              <i className="fa-solid fa-power-off"></i>
            </button>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto p-6 w-full flex-1">
        {viewMode === 'dashboard' ? (
          <div className="animate-in space-y-10">
            <header className="flex flex-col md:flex-row md:items-end justify-between gap-6">
               <div>
                  <h2 className="text-4xl font-black tracking-tighter">Operational Overview</h2>
                  <p className="text-slate-500 font-medium">Real-time procurement velocity and system health metrics.</p>
               </div>
               <div className="flex gap-4">
                  <div className="bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm min-w-[160px]">
                     <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Total Orders</p>
                     <p className="text-3xl font-black text-slate-900">{stats.total}</p>
                  </div>
                  <div className="bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm min-w-[160px]">
                     <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Pending Flow</p>
                     <p className="text-3xl font-black text-indigo-600">{stats.pending}</p>
                  </div>
               </div>
            </header>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
               <div className="lg:col-span-2 bg-slate-900 rounded-[3rem] p-10 text-white shadow-2xl relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl -mr-32 -mt-32"></div>
                  <h3 className="text-xs font-black uppercase tracking-[0.3em] text-indigo-400 mb-8">System Capability Radar</h3>
                  <StackVisualization metrics={stats.metrics} />
               </div>
               <div className="space-y-6">
                  {/* Deployment Status Card */}
                  <div className="bg-white p-8 rounded-[3rem] border border-slate-200 shadow-sm relative overflow-hidden group">
                    <div className="absolute -right-4 -top-4 w-24 h-24 bg-indigo-50 rounded-full opacity-50 group-hover:scale-110 transition-transform"></div>
                    <h3 className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-6">Cloud Infrastructure</h3>
                    <div className="space-y-4 relative z-10">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-600">Gemini Hub</span>
                        <div className={`px-3 py-1 rounded-full text-[8px] font-black uppercase ${process.env.API_KEY ? 'bg-emerald-100 text-emerald-600' : 'bg-red-100 text-red-600'}`}>
                          {process.env.API_KEY ? 'Live' : 'No API_KEY'}
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-600">Supabase Node</span>
                        <div className={`px-3 py-1 rounded-full text-[8px] font-black uppercase ${isCloudActive ? 'bg-emerald-100 text-emerald-600' : 'bg-red-100 text-red-600'}`}>
                          {isCloudActive ? 'Connected' : 'Offline'}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="bg-indigo-600 p-10 rounded-[3rem] text-white shadow-xl">
                    <h3 className="text-[10px] font-black uppercase tracking-widest text-indigo-200 mb-4">Quick Insights</h3>
                    <p className="text-sm font-medium leading-relaxed mb-6">System velocity has increased by 14% since the AI Hub was integrated.</p>
                    <button onClick={() => setViewMode('manifests')} className="w-full bg-white text-indigo-600 p-4 rounded-2xl font-black uppercase tracking-widest text-[10px] hover:bg-indigo-50 transition-all flex items-center justify-center gap-2">
                      Enter Stream <i className="fa-solid fa-arrow-right"></i>
                    </button>
                  </div>
               </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 animate-in">
            {/* Sidebar Manifest List */}
            <div className="lg:col-span-4 space-y-6">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-black uppercase text-slate-400 tracking-[0.2em]">Deployment Stream</h2>
                {currentUser.role === UserRole.SUPERVISOR && (
                  <button onClick={() => setShowNewReqModal(true)} className="bg-slate-900 text-white text-[10px] font-black px-5 py-2.5 rounded-xl hover:bg-slate-800 transition-all uppercase shadow-xl">+ New Order</button>
                )}
              </div>
              <div className="space-y-4 overflow-y-auto max-h-[calc(100vh-220px)] pr-3 custom-scrollbar">
                {requisitions.length === 0 ? (
                  <div className="p-10 border-2 border-dashed border-slate-200 rounded-[2rem] text-center text-slate-400 italic text-xs font-bold uppercase tracking-widest">No Active Requisitions</div>
                ) : requisitions.map(req => (
                  <div 
                    key={req.id} 
                    onClick={() => setSelectedReq(req)}
                    className={`group p-6 rounded-[2rem] border transition-all duration-300 cursor-pointer ${selectedReq?.id === req.id ? 'bg-white border-indigo-500 shadow-2xl ring-4 ring-indigo-500/5 scale-[1.02]' : 'bg-slate-100/50 border-slate-200 hover:border-slate-300 hover:bg-white'}`}
                  >
                    <div className="flex justify-between items-start mb-4">
                      <span className="text-[10px] font-black text-slate-400 tracking-wider">{req.id}</span>
                      <div className={`px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest ${getStatusColor(req.status)}`}>{req.status.replace(/_/g, ' ')}</div>
                    </div>
                    <h3 className="font-bold text-slate-800 leading-tight mb-2 group-hover:text-indigo-600 transition-colors">{req.title}</h3>
                    <div className="flex items-center justify-between pt-4 border-t border-slate-200/50 text-[10px] text-slate-400 font-bold">
                       <span>{req.requestor}</span>
                       <span>{req.timestamp.split(',')[0]}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Main Detail View */}
            <div className="lg:col-span-8">
              {selectedReq ? (
                <div className="bg-white rounded-[3rem] border border-slate-200 shadow-2xl overflow-hidden min-h-[600px] flex flex-col">
                  <div className="p-10 bg-slate-900 text-white">
                    <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
                      <div className="flex-1">
                        <h2 className="text-4xl font-black tracking-tighter leading-tight mb-4">{selectedReq.title}</h2>
                        <div className="flex flex-wrap gap-6 text-[11px] font-bold text-slate-400 uppercase tracking-widest">
                          <span><i className="fa-solid fa-user-circle text-orange-500 mr-2"></i>{selectedReq.requestor}</span>
                          <span><i className="fa-solid fa-calendar text-orange-500 mr-2"></i>{selectedReq.timestamp}</span>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button onClick={() => setShowAiChat(true)} className="bg-white/10 hover:bg-white/20 text-white px-6 py-3 rounded-2xl text-[10px] font-black uppercase flex items-center gap-2 border border-white/5">
                           <i className="fa-solid fa-comment-dots text-indigo-400"></i> Ask AI
                        </button>
                        <button onClick={() => handleAudit(selectedReq)} className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-3 rounded-2xl text-[10px] font-black uppercase flex items-center gap-2 shadow-lg">
                          <i className="fa-solid fa-wand-magic-sparkles"></i> AI Audit
                        </button>
                      </div>
                    </div>
                    {selectedReq.aiAuditSummary && (
                      <div className="mt-8 p-6 bg-indigo-500/10 border border-indigo-500/20 rounded-2xl relative group">
                        <p className="text-sm font-medium text-indigo-100 italic pr-8">" {selectedReq.aiAuditSummary} "</p>
                        <div className="absolute top-2 right-2 text-indigo-400 text-[8px] font-black uppercase">Automated Intelligence</div>
                      </div>
                    )}
                  </div>

                  {/* Material Table & Actions */}
                  <div className="p-10 flex-1 overflow-y-auto custom-scrollbar">
                    <table className="w-full text-left">
                      <thead className="text-[10px] font-black uppercase text-slate-400 border-b border-slate-100">
                        <tr><th className="pb-6">Material Description</th><th className="pb-6 text-center">Qty</th><th className="pb-6 text-right">Status</th></tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {selectedReq.items.map(item => (
                          <tr key={item.id} className="group hover:bg-slate-50/50">
                            <td className="py-6 font-bold text-slate-800 text-lg">{item.name}</td>
                            <td className="py-6 text-center font-black text-slate-500">{item.quantity} <span className="text-[8px] tracking-widest">{item.unit}</span></td>
                            <td className="py-6"><ItemActionCell user={currentUser} req={selectedReq} item={item} onItemUpdate={(s: ItemStatus) => updateItemStatus(selectedReq.id, item.id, s)} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="px-10 py-8 bg-slate-50 border-t border-slate-100 flex items-center justify-between">
                    <div>
                       <p className="text-[10px] font-black uppercase text-slate-400 mb-1">Assigned Protocol</p>
                       <p className="text-lg font-black text-slate-800">{getActorForStatus(selectedReq.status)}</p>
                    </div>
                    <ActionButtons user={currentUser} req={selectedReq} onUpdate={updateStatus} />
                  </div>
                </div>
              ) : (
                <div className="h-full border-4 border-dashed border-slate-200 rounded-[3rem] flex flex-col items-center justify-center p-20 text-center bg-white/50">
                  <div className="w-24 h-24 bg-slate-100 rounded-full flex items-center justify-center mb-8">
                    <i className="fa-solid fa-tower-broadcast text-4xl text-slate-300 animate-pulse"></i>
                  </div>
                  <h3 className="text-xl font-black text-slate-400 uppercase tracking-[0.2em]">Operational Stream Ready</h3>
                  <p className="text-sm text-slate-400 mt-2">Select a requisition from the stream to begin the audit.</p>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* MODALS */}
      {showNewReqModal && <NewReqModal onClose={() => setShowNewReqModal(false)} onSubmit={handleCreateReq} />}

      {/* AI CHAT OVERLAY */}
      {showAiChat && selectedReq && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[100] flex items-end sm:items-center justify-center p-6">
          <div className="bg-white rounded-[3rem] w-full max-w-2xl h-[80vh] flex flex-col overflow-hidden shadow-2xl animate-in">
             <div className="p-8 bg-slate-900 text-white flex justify-between items-center">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 bg-indigo-500 rounded-xl flex items-center justify-center text-lg"><i className="fa-solid fa-brain"></i></div>
                  <div>
                    <h3 className="text-lg font-black uppercase tracking-tighter">AI Auditor Specialist</h3>
                    <p className="text-[9px] font-black uppercase text-slate-400 tracking-widest">Requisition ID: {selectedReq.id}</p>
                  </div>
                </div>
                <button onClick={() => setShowAiChat(false)} className="text-slate-400 hover:text-white transition-colors"><i className="fa-solid fa-xmark text-2xl"></i></button>
             </div>
             <div className="flex-1 overflow-y-auto p-10 space-y-6 custom-scrollbar">
                {chatLog.length === 0 && (
                  <div className="text-center p-10 text-slate-400 space-y-4">
                    <i className="fa-solid fa-robot text-4xl opacity-20"></i>
                    <p className="text-xs font-black uppercase tracking-widest">Initialize conversation. Ask about risks, costs, or alternatives.</p>
                  </div>
                )}
                {chatLog.map((chat, i) => (
                  <div key={i} className={`flex ${chat.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[80%] p-6 rounded-[2rem] text-sm font-medium ${chat.role === 'user' ? 'bg-slate-900 text-white rounded-tr-none shadow-xl' : 'bg-slate-100 text-slate-800 rounded-tl-none border border-slate-200'}`}>
                      {chat.text}
                    </div>
                  </div>
                ))}
                {isAiThinking && (
                  <div className="flex justify-start">
                    <div className="bg-slate-100 p-6 rounded-[2rem] rounded-tl-none flex gap-2">
                       <span className="w-2 h-2 bg-indigo-500 rounded-full animate-bounce"></span>
                       <span className="w-2 h-2 bg-indigo-500 rounded-full animate-bounce delay-100"></span>
                       <span className="w-2 h-2 bg-indigo-500 rounded-full animate-bounce delay-200"></span>
                    </div>
                  </div>
                )}
             </div>
             <form onSubmit={handleAiAsk} className="p-10 border-t border-slate-100 bg-slate-50 flex gap-4">
                <input 
                  value={aiQuestion} 
                  onChange={e => setAiQuestion(e.target.value)}
                  placeholder="Ask a question about this manifest..." 
                  className="flex-1 bg-white border-2 border-slate-200 rounded-2xl px-6 py-4 text-sm font-bold focus:border-indigo-500 outline-none transition-all shadow-sm" 
                />
                <button disabled={isAiThinking || !aiQuestion.trim()} className="bg-slate-900 text-white w-14 h-14 rounded-2xl flex items-center justify-center hover:bg-indigo-600 disabled:opacity-20 transition-all shadow-lg active:scale-95">
                  <i className="fa-solid fa-paper-plane"></i>
                </button>
             </form>
          </div>
        </div>
      )}
    </div>
  );
};

const AuthScreen: React.FC<{ onLogin: (u: User) => void }> = ({ onLogin }) => {
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>(UserRole.SUPERVISOR);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);
  const isSetupRequired = !isSupabaseConfigured();

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setSuccess(''); setLoading(true);
    try {
      if (authMode === 'signup') {
        if (isSetupRequired) {
          mockDb.createUser({ name, email, role, password, isVerified: true });
          onLogin({ name, email, role, isVerified: true });
        } else {
          await realDb.signUp(email, password, name, role);
          setSuccess("Confirmation email dispatched! Check your inbox.");
        }
      } else {
        if (isSetupRequired) {
          const user = mockDb.getUserByEmail(email);
          if (user && user.password === password) onLogin({ name: user.name, email: user.email, role: user.role, isVerified: user.isVerified });
          else throw new Error("Invalid Node Credentials (Sandbox Mode)");
        } else {
          const data = await realDb.signIn(email, password);
          if (data.user) onLogin({ name: data.user.user_metadata.full_name, email: data.user.email!, role: data.user.user_metadata.role, isVerified: !!data.user.confirmed_at });
        }
      }
    } catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6">
      <div className="bg-white rounded-[3rem] w-full max-w-lg overflow-hidden shadow-2xl animate-in">
        <div className="bg-slate-900 p-12 text-center">
          <div className="w-16 h-16 bg-orange-500 rounded-2xl flex items-center justify-center text-white text-3xl mx-auto mb-4 shadow-xl"><i className="fa-solid fa-shield-halved"></i></div>
          <h2 className="text-3xl font-black text-white tracking-tighter">MatFlow<span className="text-orange-500">Pro</span></h2>
          <p className="text-slate-500 text-[9px] font-black uppercase tracking-[0.4em] mt-2">Enterprise Access Node</p>
        </div>
        <form onSubmit={handleAuth} className="p-12 space-y-6">
          <div className="flex bg-slate-100 p-1 rounded-2xl">
            <button type="button" onClick={() => setAuthMode('signin')} className={`flex-1 py-3 text-[10px] font-black uppercase rounded-xl transition-all ${authMode === 'signin' ? 'bg-white text-slate-900 shadow-md' : 'text-slate-400'}`}>Sign In</button>
            <button type="button" onClick={() => setAuthMode('signup')} className={`flex-1 py-3 text-[10px] font-black uppercase rounded-xl transition-all ${authMode === 'signup' ? 'bg-white text-slate-900 shadow-md' : 'text-slate-400'}`}>Sign Up</button>
          </div>
          {error && <div className="p-4 bg-red-50 text-red-600 text-[10px] font-black uppercase text-center rounded-2xl border border-red-100">{error}</div>}
          {success && <div className="p-4 bg-green-50 text-green-600 text-[10px] font-black uppercase text-center rounded-2xl border border-green-100">{success}</div>}
          <div className="space-y-4">
            {authMode === 'signup' && <input required value={name} onChange={e => setName(e.target.value)} placeholder="Full Name" className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl px-6 py-4 text-sm font-bold outline-none focus:border-indigo-500 transition-all" />}
            <input required type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Email Address" className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl px-6 py-4 text-sm font-bold outline-none focus:border-indigo-500 transition-all" />
            <input required type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Password" className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl px-6 py-4 text-sm font-bold outline-none focus:border-indigo-500 transition-all" />
            {authMode === 'signup' && (
              <select value={role} onChange={e => setRole(e.target.value as UserRole)} className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl px-6 py-4 text-xs font-black appearance-none focus:border-indigo-500">
                {Object.values(UserRole).map(r => <option key={r} value={r}>{r}</option>)}
              </select>
            )}
          </div>
          <button type="submit" disabled={loading} className="w-full bg-slate-900 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs hover:bg-slate-800 transition-all shadow-xl">
            {loading ? 'Authenticating...' : authMode === 'signin' ? 'Verify Identity' : 'Initialize Node'}
          </button>
        </form>
      </div>
    </div>
  );
};

const ItemActionCell = ({ user, req, item, onItemUpdate }: any) => {
  const btnClass = "px-4 py-2 rounded-xl text-[9px] font-black uppercase tracking-widest transition-all";
  if (user.role === UserRole.LEAD_ENGINEER && req.status === 'ENGINEER_APPROVAL_PENDING') {
    return (
      <div className="flex justify-end gap-2">
        <button onClick={() => onItemUpdate('APPROVED')} className={`${btnClass} ${item.status === 'APPROVED' ? 'bg-emerald-600 text-white shadow-lg' : 'bg-slate-100 text-slate-400 hover:bg-emerald-50 hover:text-emerald-600'}`}>Approve</button>
        <button onClick={() => onItemUpdate('DISAPPROVED')} className={`${btnClass} ${item.status === 'DISAPPROVED' ? 'bg-red-600 text-white shadow-lg' : 'bg-slate-100 text-slate-400 hover:bg-red-50 hover:text-red-600'}`}>Reject</button>
      </div>
    );
  }
  const styles: Record<string, string> = { 'PENDING': 'text-slate-300', 'APPROVED': 'text-emerald-500', 'DISAPPROVED': 'text-red-500', 'IN_STORE': 'text-indigo-500', 'NOT_IN_STORE': 'text-orange-500', 'LOCAL_PURCHASE': 'text-emerald-600 font-black', 'UNAVAILABLE': 'text-red-600 font-black' };
  return <div className={`text-right text-[10px] font-black uppercase tracking-widest ${styles[item.status] || ''}`}>{item.status.replace(/_/g, ' ')}</div>;
};

const ActionButtons = ({ user, req, onUpdate }: any) => {
  const btnClass = "bg-slate-900 text-white px-8 py-4 rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-xl hover:bg-slate-800 disabled:opacity-20 transition-all hover:scale-105 active:scale-95";
  if (user.role === UserRole.LEAD_ENGINEER && req.status === 'ENGINEER_APPROVAL_PENDING') {
    const isReady = req.items.every((it: any) => it.status === 'APPROVED' || it.status === 'DISAPPROVED');
    return <button disabled={!isReady} onClick={() => onUpdate(req.id, 'PURCHASE_DEPT_REVIEW')} className={btnClass}>Commit Audit</button>;
  }
  if (user.role === UserRole.PURCHASE_DEPT && req.status === 'PURCHASE_DEPT_REVIEW') return <button onClick={() => onUpdate(req.id, 'STORE_CHECK')} className={btnClass}>Route to Store</button>;
  if (user.role === UserRole.STORE_INCHARGE && req.status === 'STORE_CHECK') return <button onClick={() => onUpdate(req.id, 'PROCUREMENT_ASSIGNED')} className={btnClass}>Confirm Store Check</button>;
  if (user.role === UserRole.PURCHASE_DEPT && req.status === 'PROCUREMENT_ASSIGNED') return <button onClick={() => onUpdate(req.id, 'MARKET_SOURCING')} className={btnClass}>Deploy Purchaser</button>;
  if (user.role === UserRole.PURCHASER && req.status === 'MARKET_SOURCING') return <button onClick={() => onUpdate(req.id, 'COLLECTION_PENDING')} className={btnClass}>Authorize Collection</button>;
  if (user.role === UserRole.LEAD_ENGINEER && req.status === 'COLLECTION_PENDING') return <button onClick={() => onUpdate(req.id, 'COMPLETED')} className={btnClass}>Confirm On-Site Delivery</button>;
  return <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest italic animate-pulse">Waiting for {getActorForStatus(req.status)}</span>;
};

const NewReqModal = ({ onClose, onSubmit }: any) => {
  const [title, setTitle] = useState('');
  const [items, setItems] = useState([{ id: '1', name: '', quantity: 1, unit: 'pcs', status: 'PENDING' }]);
  const addItem = () => setItems([...items, { id: Date.now().toString(), name: '', quantity: 1, unit: 'pcs', status: 'PENDING' }]);
  return (
    <div className="fixed inset-0 bg-slate-950/90 backdrop-blur-md z-[100] flex items-center justify-center p-6">
      <div className="bg-white rounded-[3rem] w-full max-w-xl flex flex-col overflow-hidden animate-in shadow-2xl">
        <div className="p-10 bg-slate-900 text-white flex justify-between items-center">
          <h2 className="text-2xl font-black uppercase tracking-tighter">New Manifest</h2>
          <button onClick={onClose} className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center hover:bg-red-500 transition-colors"><i className="fa-solid fa-xmark"></i></button>
        </div>
        <div className="p-10 space-y-6 overflow-y-auto max-h-[60vh] custom-scrollbar">
          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest px-2">Project Identifier</label>
            <input required autoFocus value={title} onChange={e => setTitle(e.target.value)} className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl px-6 py-4 text-sm font-bold focus:border-indigo-500 outline-none transition-all" placeholder="Project or Sector Alpha" />
          </div>
          <div className="space-y-4">
             <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest px-2">Material Manifest</label>
            {items.map((it, idx) => (
              <div key={idx} className="flex gap-4 p-4 bg-slate-50 rounded-2xl border border-slate-100 items-center">
                <input required placeholder="Material Name" value={it.name} onChange={e => { const n = [...items]; n[idx].name = e.target.value; setItems(n); }} className="flex-1 bg-transparent border-none outline-none text-sm font-bold" />
                <input required type="number" className="w-16 bg-white rounded-lg text-center text-xs font-black p-2 border border-slate-200" value={it.quantity} onChange={e => { const n = [...items]; n[idx].quantity = parseInt(e.target.value); setItems(n); }} />
                <button tabIndex={-1} onClick={() => setItems(items.filter((_, i) => i !== idx))} className="text-slate-300 hover:text-red-500 transition-colors"><i className="fa-solid fa-trash-can"></i></button>
              </div>
            ))}
          </div>
          <button onClick={addItem} className="w-full py-4 border-2 border-dashed border-slate-200 rounded-2xl text-[10px] font-black uppercase text-slate-400 hover:border-indigo-400 hover:bg-indigo-50/50 transition-all">+ Add Entry</button>
        </div>
        <div className="p-10 bg-slate-50 border-t border-slate-100 flex justify-end gap-4">
          <button onClick={onClose} className="text-xs font-black uppercase text-slate-400 px-4">Abort</button>
          <button disabled={!title || items.some(i => !i.name)} onClick={() => onSubmit(title, items)} className="bg-slate-900 text-white px-10 py-4 rounded-2xl text-xs font-black uppercase shadow-lg shadow-slate-900/20 active:scale-95 transition-all">Deploy Manifest</button>
        </div>
      </div>
    </div>
  );
};

// Logic Helpers
const getStatusColor = (status: RequisitionStatus) => { 
  switch (status) { 
    case 'COMPLETED': return 'bg-emerald-100 text-emerald-700'; 
    case 'REJECTED': return 'bg-red-100 text-red-700'; 
    default: return 'bg-orange-100 text-orange-700'; 
  } 
};

const getActorForStatus = (status: RequisitionStatus): UserRole => { 
  switch (status) { 
    case 'ENGINEER_APPROVAL_PENDING': return UserRole.LEAD_ENGINEER; 
    case 'STORE_CHECK': return UserRole.STORE_INCHARGE; 
    case 'MARKET_SOURCING': return UserRole.PURCHASER; 
    case 'COLLECTION_PENDING': return UserRole.LEAD_ENGINEER; 
    default: return UserRole.PURCHASE_DEPT; 
  } 
};

export default App;