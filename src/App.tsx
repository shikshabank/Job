/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, createContext, useContext, ReactNode } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { doc, getDoc, setDoc, query, collection, orderBy, onSnapshot, where, addDoc } from 'firebase/firestore';
import { auth, db, signInWithGoogle, logout } from './lib/firebase';
import { generateBio, suggestJobImprovements } from './lib/gemini';
import { Briefcase, User, LayoutDashboard, LogOut, Plus, Search, MapPin, Building2, ChevronRight, Send, CheckCircle2, Clock, Sparkles } from 'lucide-react';

// --- Types ---
type UserRole = 'candidate' | 'employer' | null;

interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: UserRole;
  bio?: string;
  title?: string;
  skills?: string[];
  location?: string;
  companyName?: string;
  website?: string;
}

interface AuthContextType {
  user: FirebaseUser | null;
  profile: UserProfile | null;
  loading: boolean;
  signIn: () => Promise<void>;
  signOutUser: () => Promise<void>;
  updateProfileRole: (role: UserRole) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};

// --- Components ---

function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setUser(user);
      if (user) {
        const docRef = doc(db, 'users', user.uid);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          setProfile(docSnap.data() as UserProfile);
        } else {
          setProfile(null);
        }
      } else {
        setProfile(null);
      }
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  const signIn = async () => {
    await signInWithGoogle();
  };

  const signOutUser = async () => {
    await logout();
  };

  const updateProfileRole = async (role: UserRole) => {
    if (!user) return;
    const newProfile: UserProfile = {
      uid: user.uid,
      email: user.email || '',
      displayName: user.displayName || '',
      photoURL: user.photoURL || '',
      role,
      createdAt: new Date().toISOString()
    } as any;
    
    await setDoc(doc(db, 'users', user.uid), newProfile);
    setProfile(newProfile);
  };

  return (
    <AuthContext.Provider value={{ user, profile, loading, signIn, signOutUser, updateProfileRole }}>
      {children}
    </AuthContext.Provider>
  );
}

// --- Main Application Components ---

export default function App() {
  const [currentPage, setCurrentPage] = useState<'home' | 'dashboard' | 'profile'>('home');

  return (
    <AuthProvider>
      <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
        <Navbar onNavigate={setCurrentPage} currentPage={currentPage} />
        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <AnimatePresence mode="wait">
            {currentPage === 'home' && <Home key="home" onNavigate={setCurrentPage} />}
            {currentPage === 'dashboard' && <Dashboard key="dashboard" />}
            {currentPage === 'profile' && <Profile key="profile" />}
          </AnimatePresence>
        </main>
      </div>
    </AuthProvider>
  );
}

function Navbar({ onNavigate, currentPage }: { onNavigate: (page: any) => void, currentPage: string }) {
  const { user, profile, signIn, signOutUser } = useAuth();
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  return (
    <nav className="h-20 bg-white border-b border-slate-200 sticky top-0 z-50 flex items-center">
      <div className="max-w-7xl mx-auto w-full px-10 flex justify-between items-center">
        <div className="flex items-center gap-2 cursor-pointer" onClick={() => onNavigate('home')}>
          <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center">
            <Briefcase className="w-5 h-5 text-white" />
          </div>
          <span className="text-xl font-bold tracking-tight text-slate-800 uppercase">OppHub</span>
        </div>

        <div className="hidden md:flex items-center gap-8">
          <button 
            onClick={() => onNavigate('home')}
            className={`text-sm font-medium transition-colors ${currentPage === 'home' ? 'text-indigo-600' : 'text-slate-600 hover:text-indigo-600'}`}
          >
            Browse Jobs
          </button>
          <a href="#" className="text-sm font-medium text-slate-600 hover:text-indigo-600 transition-colors">For Companies</a>
          {user && (
            <button 
              onClick={() => onNavigate('dashboard')}
              className={`text-sm font-medium transition-colors ${currentPage === 'dashboard' ? 'text-indigo-600' : 'text-slate-600 hover:text-indigo-600'}`}
            >
              Dashboard
            </button>
          )}
          {user ? (
            <div className="flex items-center gap-4">
              <button 
                onClick={() => onNavigate('profile')}
                className="flex items-center gap-2 bg-slate-50 px-4 py-2 rounded-full hover:bg-slate-100 transition-colors"
              >
                <img src={user.photoURL || ''} className="w-6 h-6 rounded-full" alt="" />
                <span className="text-sm font-medium text-slate-700">{user.displayName?.split(' ')[0]}</span>
              </button>
              <button onClick={signOutUser} className="text-slate-400 hover:text-red-500 transition-colors">
                <LogOut className="w-5 h-5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-4">
              <button onClick={signIn} className="text-sm font-semibold text-slate-700 hover:text-indigo-600">Sign In</button>
              <button onClick={signIn} className="px-5 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-full shadow-lg shadow-indigo-100 hover:bg-indigo-700 transition-all">Post for Free</button>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
}

// --- Home Page ---
function Home({ onNavigate }: { onNavigate: (page: any) => void, key?: string }) {
  const [jobs, setJobs] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const { user, profile, updateProfileRole } = useAuth();

  useEffect(() => {
    const q = query(collection(db, 'jobs'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const jobsData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setJobs(jobsData);
    });
    return unsubscribe;
  }, []);

  const filteredJobs = jobs.filter(job => 
    job.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    job.companyName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    job.category?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // Role Selection Modal
  const showRoleSelection = user && !profile?.role;

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}>
      {/* Hero Section */}
      <section className="px-10 py-16 bg-white rounded-[40px] mb-12 shadow-sm border border-slate-100">
        <div className="max-w-4xl mx-auto text-center md:text-left">
          <h1 className="text-5xl font-extrabold text-slate-900 leading-[1.1] mb-6">
            The direct bridge between <span className="text-indigo-600">talented youngsters</span> and <span className="text-indigo-600">great vision</span>.
          </h1>
          <p className="text-lg text-slate-500 max-w-2xl mb-10 leading-relaxed mx-auto md:mx-0">
            A zero-cost platform dedicated to launching youth careers. Verified companies, high-value internships, and full-time entry roles—all in one place.
          </p>

          {/* Search Bar */}
          <div className="p-2 bg-slate-100 rounded-2xl flex flex-col md:flex-row items-center gap-2 shadow-inner border border-slate-200">
            <div className="flex-1 flex items-center gap-3 px-4 w-full">
              <Search className="text-slate-400 w-5 h-5" />
              <input 
                type="text" 
                placeholder="Job title, skill, or keyword" 
                className="bg-transparent border-none outline-none w-full text-slate-700 text-sm py-2"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <div className="hidden md:block w-px h-8 bg-slate-300 mx-2"></div>
            <div className="flex-1 flex items-center gap-3 px-4 w-full">
              <MapPin className="text-slate-400 w-5 h-5" />
              <input type="text" placeholder="City or Remote" className="bg-transparent border-none outline-none w-full text-slate-700 text-sm py-2" />
            </div>
            <button className="bg-indigo-600 text-white px-8 py-4 rounded-xl font-bold text-sm hover:bg-indigo-700 w-full md:w-auto shadow-lg shadow-indigo-100 transition-all active:scale-95">
              Find Opportunities
            </button>
          </div>
        </div>
      </section>

      {/* Content Area - 12 Column Grid */}
      <div className="grid grid-cols-12 gap-8">
        {/* Sidebar Stats */}
        <aside className="col-span-12 lg:col-span-3 space-y-4">
          <div className="p-8 bg-white rounded-3xl border border-slate-200 shadow-sm">
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-400 mb-6">Impact Today</h3>
            <div className="space-y-6">
              <div>
                <p className="text-3xl font-extrabold text-slate-800">1,240</p>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Jobs posted today</p>
              </div>
              <div className="h-px bg-slate-100"></div>
              <div>
                <p className="text-3xl font-extrabold text-slate-800">8.5k</p>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Hired this month</p>
              </div>
            </div>
          </div>
          <div className="p-8 bg-indigo-600 rounded-3xl text-white shadow-xl shadow-indigo-100 relative overflow-hidden group">
            <h3 className="text-xl font-bold mb-3 relative z-10">No Fees. Ever.</h3>
            <p className="text-sm text-indigo-100 leading-relaxed opacity-90 relative z-10">
              We believe access to opportunity should never be behind a paywall. Supporting the next generation of builders.
            </p>
            <div className="absolute -right-8 -bottom-8 w-24 h-24 bg-white/10 rounded-full blur-2xl group-hover:scale-150 transition-transform duration-700"></div>
          </div>
        </aside>

        {/* Job Listings Grid */}
        <div className="col-span-12 lg:col-span-9">
          <div className="flex items-center justify-between mb-8 px-2">
            <h2 className="text-2xl font-bold text-slate-800">Featured Opportunities</h2>
            <button className="text-sm font-bold text-indigo-600 hover:underline flex items-center group">
              View all <ChevronRight className="w-4 h-4 ml-1 group-hover:ml-2 transition-all" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredJobs.length > 0 ? (
              filteredJobs.map((job) => (
                <JobCard 
                  key={job.id}
                  id={job.id}
                  title={job.title} 
                  company={job.employerName} 
                  location={job.location} 
                  salary={job.salaryRange} 
                  type={job.jobType}
                  tags={[job.category, ...job.requirements.split(',').slice(0, 2)]}
                />
              ))
            ) : (
              <div className="col-span-full text-center py-20 bg-white rounded-3xl border border-slate-100 shadow-sm">
                <p className="text-slate-400 font-medium italic">No opportunities found matching your search. Try different keywords.</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Role Selection Overlay */}
      {showRoleSelection && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <motion.div 
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-3xl p-8 max-w-lg w-full shadow-2xl text-center"
          >
            <h3 className="text-2xl font-bold mb-2">Welcome to OppHub!</h3>
            <p className="text-slate-600 mb-8">How would you like to use the platform?</p>
            
            <div className="grid grid-cols-2 gap-4">
              <button 
                onClick={() => updateProfileRole('candidate')}
                className="group p-6 rounded-2xl border-2 border-slate-100 hover:border-indigo-600 transition-all text-left"
              >
                <div className="bg-indigo-50 p-3 rounded-xl inline-block mb-4 group-hover:bg-indigo-600 transition-colors">
                  <User className="w-6 h-6 text-indigo-600 group-hover:text-white" />
                </div>
                <div className="font-bold text-lg">Job Seeker</div>
                <div className="text-sm text-slate-500">I want to find a job</div>
              </button>
              
              <button 
                onClick={() => updateProfileRole('employer')}
                className="group p-6 rounded-2xl border-2 border-slate-100 hover:border-indigo-600 transition-all text-left"
              >
                <div className="bg-emerald-50 p-3 rounded-xl inline-block mb-4 group-hover:bg-emerald-600 transition-colors">
                  <Building2 className="w-6 h-6 text-emerald-600 group-hover:text-white" />
                </div>
                <div className="font-bold text-lg">Employer</div>
                <div className="text-sm text-slate-500">I want to hire talent</div>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </motion.div>
  );
}

function JobCard({ id, title, company, location, salary, type, tags }: any) {
  const { user, profile } = useAuth();
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);

  const handleApply = async () => {
    if (!user) return alert('Please sign in to apply');
    if (profile?.role !== 'candidate') return alert('Only candidates can apply to jobs');
    
    setApplying(true);
    try {
      await addDoc(collection(db, 'applications'), {
        jobId: id,
        candidateId: user.uid,
        candidateName: user.displayName,
        candidateEmail: user.email,
        employerId: 'system',
        status: 'pending',
        appliedAt: new Date().toISOString()
      });
      setApplied(true);
    } catch (e) {
      console.error(e);
    } finally {
      setApplying(false);
    }
  };

  const getStatusColor = (type: string) => {
    switch (type?.toLowerCase()) {
      case 'full-time': return 'bg-indigo-50 text-indigo-600';
      case 'contract': return 'bg-amber-50 text-amber-600';
      case 'part-time': return 'bg-blue-50 text-blue-600';
      case 'remote': return 'bg-emerald-50 text-emerald-600';
      default: return 'bg-slate-100 text-slate-500';
    }
  };

  return (
    <motion.div 
      whileHover={{ y: -4 }}
      className="p-6 bg-white rounded-2xl border border-slate-200 hover:border-indigo-200 hover:shadow-md transition-all cursor-pointer group relative overflow-hidden"
    >
      <div className="flex items-center gap-4 mb-5">
        <div className="w-14 h-14 bg-slate-100 rounded-xl flex items-center justify-center font-bold text-slate-400 group-hover:bg-indigo-50 group-hover:text-indigo-600 transition-colors">
          {company?.slice(0, 2).toUpperCase() || 'JB'}
        </div>
        <div>
          <h4 className="font-bold text-slate-800 group-hover:text-indigo-600 transition-colors line-clamp-1">{title}</h4>
          <p className="text-sm text-slate-500 font-medium">
            {company} • {location}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 pt-2">
        <span className={`px-2 py-1 ${getStatusColor(type)} text-[10px] font-bold rounded uppercase tracking-wider`}>
          {type}
        </span>
        {tags.filter(Boolean).slice(0, 2).map((tag: string) => (
          <span key={tag} className="px-2 py-1 bg-slate-100 text-slate-500 text-[10px] font-bold rounded uppercase tracking-wider">
            {tag}
          </span>
        ))}
      </div>

      <div className="mt-6 pt-4 border-t border-slate-50 flex items-center justify-between">
        <span className="text-slate-900 font-bold text-sm tracking-tight">{salary}</span>
        {profile?.role === 'candidate' && (
          <button 
            onClick={(e) => { e.stopPropagation(); handleApply(); }}
            disabled={applied || applying}
            className={`px-4 py-2 rounded-lg font-bold text-xs transition-all ${
              applied ? 'bg-emerald-500 text-white' : 'bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm shadow-indigo-100'
            }`}
          >
            {applying ? '...' : applied ? 'Applied' : 'Quick Apply'}
          </button>
        )}
      </div>
    </motion.div>
  );
}

// --- Dashboard ---
function Dashboard({ key }: { key?: string }) {
  const { profile } = useAuth();
  
  if (!profile) return <div className="text-center py-20">Please wait while we load your profile...</div>;

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-8">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-4xl font-extrabold">Hello, {profile.displayName.split(' ')[0]}!</h1>
          <p className="text-slate-500 mt-2">Manage your {profile.role === 'employer' ? 'hiring' : 'applications'} and profile.</p>
        </div>
        <div className="bg-white p-1 rounded-2xl border border-slate-200 flex">
          <button className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold">Activity</button>
          <button className="px-4 py-2 rounded-xl text-slate-500 text-sm font-bold">Messages</button>
        </div>
      </div>

      {profile.role === 'employer' ? <EmployerDashboard /> : <CandidateDashboard />}
    </motion.div>
  );
}

function EmployerDashboard() {
  const { user, profile } = useAuth();
  const [jobs, setJobs] = useState<any[]>([]);
  const [showModal, setShowModal] = useState(false);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, 'jobs'), where('employerId', '==', user.uid));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setJobs(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    return unsubscribe;
  }, [user]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
      <div className="lg:col-span-2 space-y-6">
        <div className="flex justify-between items-center">
          <h2 className="text-2xl font-bold">Your Active Jobs</h2>
          <button 
            onClick={() => setShowModal(true)}
            className="bg-indigo-600 text-white px-4 py-2 rounded-xl text-sm font-bold flex items-center space-x-2 hover:bg-indigo-700 active:scale-95 transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>Post New Job</span>
          </button>
        </div>
        
        <div className="space-y-4">
           {jobs.length > 0 ? (
             jobs.map((job) => (
               <div key={job.id} className="bg-white p-6 rounded-3xl border border-slate-100 flex justify-between items-center group cursor-pointer hover:border-indigo-100 transition-all">
                  <div className="flex items-center space-x-4">
                    <div className="bg-indigo-50 p-3 rounded-2xl text-indigo-600">
                      <Briefcase className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="font-bold text-lg group-hover:text-indigo-600 transition-colors">{job.title}</h3>
                      <p className="text-sm text-slate-500">
                        {job.status === 'open' ? 'Active' : 'Closed'} • {new Date(job.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="text-slate-300" />
               </div>
             ))
           ) : (
             <div className="text-center py-12 bg-white rounded-3xl border border-dashed border-slate-200">
                <p className="text-slate-400">You haven't posted any jobs yet.</p>
             </div>
           )}
        </div>
      </div>

      <div className="space-y-6">
        <h2 className="text-2xl font-bold">Recent Applications</h2>
        <div className="space-y-4">
           <ApplicationsList employerId={user?.uid} />
        </div>
      </div>

      {showModal && <JobModal onClose={() => setShowModal(false)} />}
    </div>
  );
}

function JobModal({ onClose }: { onClose: () => void }) {
  const { user, profile } = useAuth();
  const [loading, setLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState<string | null>(null);

  const handleAiSuggest = async () => {
    const title = (document.getElementsByName('title')[0] as HTMLInputElement).value;
    const desc = (document.getElementsByName('description')[0] as HTMLTextAreaElement).value;
    if (!title || !desc) return alert('Please enter a title and description first');
    
    setAiLoading(true);
    try {
      const suggestions = await suggestJobImprovements(title, desc);
      setAiSuggestions(suggestions || null);
    } catch (e) {
      console.error(e);
    } finally {
      setAiLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user) return;
    setLoading(true);
    
    const formData = new FormData(e.currentTarget);
    const jobData = {
      employerId: user.uid,
      employerName: profile?.companyName || user.displayName,
      title: formData.get('title'),
      description: formData.get('description'),
      requirements: formData.get('requirements'),
      salaryRange: formData.get('salary'),
      location: formData.get('location'),
      jobType: formData.get('type'),
      category: formData.get('category'),
      status: 'open',
      createdAt: new Date().toISOString()
    };

    try {
      await addDoc(collection(db, 'jobs'), jobData);
      onClose();
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-white rounded-3xl p-8 max-w-2xl w-full shadow-2xl overflow-y-auto max-h-[90vh]">
        <h3 className="text-2xl font-bold mb-6">Post a New Opportunity</h3>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Job Title</label>
              <input name="title" required className="w-full bg-slate-50 border-none rounded-xl p-3" placeholder="e.g. Senior Frontend Developer" />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Category</label>
              <input name="category" required className="w-full bg-slate-50 border-none rounded-xl p-3" placeholder="e.g. Engineering" />
            </div>
          </div>
          
          <div>
            <div className="flex justify-between items-center mb-2">
              <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block">Description</label>
              <button 
                type="button" 
                onClick={handleAiSuggest}
                disabled={aiLoading}
                className="text-[10px] font-bold text-indigo-600 flex items-center space-x-1 hover:text-indigo-700 disabled:opacity-50"
              >
                <Sparkles className="w-3 h-3" />
                <span>{aiLoading ? 'Thinking...' : 'AI Suggestions'}</span>
              </button>
            </div>
            <textarea name="description" required className="w-full bg-slate-50 border-none rounded-xl p-3" rows={3} placeholder="Describe the role..." />
            {aiSuggestions && (
              <div className="mt-2 p-3 bg-indigo-50 rounded-xl text-xs text-indigo-700 leading-relaxed italic">
                <strong>AI Tip:</strong> {aiSuggestions}
              </div>
            )}
          </div>
          
          <div>
            <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Requirements (comma separated)</label>
            <input name="requirements" required className="w-full bg-slate-50 border-none rounded-xl p-3" placeholder="React, TypeScript, 3+ years experience" />
          </div>

          <div className="grid grid-cols-3 gap-4">
             <div>
              <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Location</label>
              <input name="location" required className="w-full bg-slate-50 border-none rounded-xl p-3" placeholder="Remote or City" />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Salary Range</label>
              <input name="salary" required className="w-full bg-slate-50 border-none rounded-xl p-3" placeholder="e.g. $50k - $80k" />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Type</label>
              <select name="type" className="w-full bg-slate-50 border-none rounded-xl p-3">
                <option value="full-time">Full-time</option>
                <option value="part-time">Part-time</option>
                <option value="contract">Contract</option>
                <option value="remote">Remote</option>
              </select>
            </div>
          </div>

          <div className="flex space-x-3 pt-4">
            <button type="button" onClick={onClose} className="flex-1 py-3 bg-slate-100 text-slate-600 font-bold rounded-xl hover:bg-slate-200 transition-all">Cancel</button>
            <button type="submit" disabled={loading} className="flex-2 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-100">
              {loading ? 'Posting...' : 'Post Job'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

function ApplicationsList({ employerId }: { employerId?: string }) {
  const [apps, setApps] = useState<any[]>([]);

  useEffect(() => {
    if (!employerId) return;
    const q = query(collection(db, 'applications'), where('employerId', '==', employerId));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setApps(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    return unsubscribe;
  }, [employerId]);

  if (apps.length === 0) return <p className="text-sm text-slate-400 italic text-center py-8">No applications yet.</p>;

  return (
     <div className="space-y-4">
        {apps.map((app) => (
          <div key={app.id} className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm">
            <div className="flex items-center space-x-3 mb-3">
              <div className="w-10 h-10 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-600 font-bold">
                {app.candidateName?.charAt(0)}
              </div>
              <div>
                <p className="font-bold text-slate-900">{app.candidateName}</p>
                <p className="text-xs text-slate-500">{app.candidateEmail}</p>
              </div>
            </div>
            <div className="flex space-x-2">
              <button className="flex-1 py-2 bg-indigo-50 text-indigo-600 text-xs font-bold rounded-xl">View Details</button>
              <button className="flex-1 py-2 bg-slate-900 text-white text-xs font-bold rounded-xl active:bg-slate-800">Review</button>
            </div>
          </div>
        ))}
     </div>
  );
}

function CandidateDashboard() {
  const { user } = useAuth();
  const [apps, setApps] = useState<any[]>([]);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, 'applications'), where('candidateId', '==', user.uid));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setApps(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    return unsubscribe;
  }, [user]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
      <div className="lg:col-span-2 space-y-6">
        <h2 className="text-2xl font-bold">Applied Jobs</h2>
        <div className="space-y-4">
           {apps.length > 0 ? (
             apps.map((app, i) => (
               <div key={i} className="bg-white p-6 rounded-3xl border border-neutral-100 flex border-l-4 border-l-indigo-600 justify-between items-center group cursor-pointer hover:shadow-md transition-all">
                  <div>
                    <h3 className="font-bold text-lg group-hover:text-indigo-600 transition-colors">Application #{app.id.slice(0, 5)}</h3>
                    <div className="flex items-center text-sm text-slate-500 space-x-3 mt-1">
                      <span className="flex items-center"><Building2 className="w-4 h-4 mr-1 text-slate-300" /> System Employer</span>
                      <span className="flex items-center"><Clock className="w-4 h-4 mr-1 text-slate-300" /> {new Date(app.appliedAt).toLocaleDateString()}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="inline-flex items-center px-3 py-1 bg-indigo-50 text-indigo-700 text-xs font-bold rounded-full mb-1">
                      <CheckCircle2 className="w-3 h-3 mr-1" />
                      {app.status}
                    </div>
                  </div>
               </div>
             ))
           ) : (
             <div className="text-center py-12 bg-white rounded-3xl border border-dashed border-slate-200">
                <p className="text-slate-400">You haven't applied to any jobs yet.</p>
                <button onClick={() => window.scrollTo({ top: 500, behavior: 'smooth' })} className="mt-4 text-indigo-600 font-bold text-sm">Browse jobs</button>
             </div>
           )}
        </div>
      </div>

      <div className="space-y-6">
        <h2 className="text-2xl font-bold">Recommended for You</h2>
        <div className="bg-indigo-600 rounded-3xl p-6 text-white overflow-hidden relative shadow-xl shadow-indigo-100">
          <div className="relative z-10">
            <h3 className="text-xl font-bold mb-2">Build your <span className="underline decoration-indigo-300 italic font-serif leading-relaxed">perfect</span> profile</h3>
            <p className="text-indigo-100 text-xs mb-6 opacity-80 leading-relaxed">Profiles with skills and a strong bio get 3x more views from recruiters.</p>
            <button className="w-full py-3 bg-white text-indigo-600 font-bold rounded-2xl hover:bg-indigo-50 transition-colors shadow-lg active:scale-95 transition-all">Start Building</button>
          </div>
          <div className="absolute -right-4 -bottom-4 w-24 h-24 bg-indigo-500 rounded-full blur-2xl opacity-50"></div>
          <div className="absolute -left-4 -top-4 w-16 h-16 bg-indigo-700 rounded-full blur-2xl opacity-50"></div>
        </div>
      </div>
    </div>
  );
}

// --- Profile ---
function Profile({ key }: { key?: string }) {
  const { profile, user } = useAuth();
  const [bio, setBio] = useState('');
  const [generating, setGenerating] = useState(false);
  
  useEffect(() => {
    if (profile?.bio) setBio(profile.bio);
  }, [profile]);

  if (!profile) return null;

  const handleGenerateBio = async () => {
    const title = (document.getElementById('profile-title') as HTMLInputElement).value || profile.role || 'Professional';
    const skills = profile.skills || ['Creativity', 'Teamwork'];
    
    setGenerating(true);
    try {
      const newBio = await generateBio(profile.displayName, title, skills);
      if (newBio) setBio(newBio);
    } catch (e) {
      console.error(e);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} className="max-w-3xl mx-auto">
      <div className="bg-white rounded-[40px] shadow-sm border border-slate-100 overflow-hidden">
        {/* Header / Bio */}
        <div className="p-8 pb-0 text-center">
          <div className="relative inline-block mb-6">
            <img src={profile.photoURL} className="w-32 h-32 rounded-[32px] mx-auto border-4 border-white shadow-xl" alt="" />
            <div className="absolute -bottom-2 -right-2 bg-indigo-600 p-2 rounded-xl text-white shadow-lg">
              <Plus className="w-4 h-4" />
            </div>
          </div>
          <h1 className="text-3xl font-extrabold text-slate-900">{profile.displayName}</h1>
          <p className="text-slate-500 font-medium mb-6 uppercase tracking-widest text-xs mt-1">{profile.role}</p>
          
          <div className="flex justify-center space-x-2 mb-8">
            {['TypeScript', 'Product Management', 'Market Research'].map(tag => (
              <span key={tag} className="px-4 py-1.5 bg-slate-50 border border-slate-100 text-slate-600 text-sm font-semibold rounded-full">{tag}</span>
            ))}
          </div>
        </div>

        {/* Content Tabs */}
        <div className="px-10 pb-12">
          <div className="space-y-6">
            <div>
              <div className="flex justify-between items-center mb-2">
                <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block">Short Bio</label>
                <button 
                  onClick={handleGenerateBio}
                  disabled={generating}
                  className="text-[10px] font-bold text-indigo-600 flex items-center space-x-1 hover:text-indigo-700 disabled:opacity-50"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{generating ? 'Writing...' : 'AI Generate Bio'}</span>
                </button>
              </div>
              <textarea 
                className="w-full bg-slate-50 border-none rounded-2xl p-4 text-slate-700 focus:ring-2 focus:ring-indigo-500" 
                rows={4}
                placeholder="Tell us about yourself..."
                value={bio}
                onChange={(e) => setBio(e.target.value)}
              />
            </div>
            
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Location</label>
                <input 
                  type="text" 
                  className="w-full bg-slate-50 border-none rounded-2xl p-4 text-slate-700 focus:ring-2 focus:ring-indigo-500" 
                  defaultValue={profile.location || "Bangalore, India"}
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Website / LinkedIn</label>
                <input 
                  type="text" 
                  className="w-full bg-slate-50 border-none rounded-2xl p-4 text-slate-700 focus:ring-2 focus:ring-indigo-500" 
                  defaultValue={profile.website || "linkedin.com/in/gaurav"}
                />
              </div>
            </div>
            <input id="profile-title" type="hidden" defaultValue={profile.title} />

            <button className="w-full py-4 bg-indigo-600 text-white font-bold rounded-2xl shadow-lg shadow-indigo-200 hover:bg-indigo-700 transition-all">Save Changes</button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
