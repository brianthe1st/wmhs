import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import LandingPage from './components/LandingPage';
import AuthPage from './components/AuthPage';
import Layout   from './components/shared/Layout';
import { Spinner } from './components/shared/UI';
import { MyClassroomsPage } from './components/shared/ClassroomPage';

import { AdminDashboard, AdminClasses, AdminTeachers, AdminStudents, AdminAnnouncements, AdminPromotion, AdminActivity } from './components/admin/AdminPages';
import { TeacherDashboard, TeacherGrading, TeacherReports, ChangePassword } from './components/teacher/TeacherPages';
import { StudentDashboard, StudentMyWork, StudentAnnouncements, StudentResults } from './components/student/StudentPages';

import { NotificationProvider } from './context/NotificationContext';
import { TimeProvider } from './context/TimeContext';

function Portal() {
  const { currentUser, loading } = useAuth();
  const [activePage, setActivePage] = useState('dashboard');
  const [selectedModuleId, setSelectedModuleId] = useState(null);
  const [classroomTab, setClassroomTab] = useState('stream');
  const [showLanding, setShowLanding] = useState(true);
  const [authMode, setAuthMode] = useState('login');

  // Show the landing page again whenever someone signs out.
  useEffect(() => {
    if (!currentUser) {
      setShowLanding(true);
      setSelectedModuleId(null);
      setClassroomTab('stream');
      setActivePage('dashboard');
    }
  }, [currentUser]);

  const openClassroom = (moduleId, tab = 'stream') => {
    setClassroomTab(tab || 'stream');
    setSelectedModuleId(moduleId);
    setActivePage('classroom');
    window.scrollTo(0, 0);
  };

  const handleNavClick = (key) => {
    setSelectedModuleId(null);
    setClassroomTab('stream');
    setActivePage(key);
  };

  const handleNotificationSelect = (item) => {
    if (item.moduleId && (currentUser.role === 'student' || currentUser.role === 'teacher')) {
      openClassroom(item.moduleId, item.tab || 'stream');
    } else if (item.page) {
      setSelectedModuleId(null);
      setActivePage(item.page);
      window.scrollTo(0, 0);
    }
  };

  if (loading) {
    return (
      <div className="app-shell" style={{ alignItems:'center', justifyContent:'center' }}>
        <Spinner />
      </div>
    );
  }

  if (!currentUser) {
    if (showLanding) {
      return <LandingPage onEnter={(mode) => { setAuthMode(mode); setShowLanding(false); }} />;
    }
    return <AuthPage initialMode={authMode} onBack={() => setShowLanding(true)} />;
  }

  // A temporary password (set by the office) must be replaced before anything else is usable.
  if (currentUser.must_change_password) {
    return (
      <div className="app-shell" style={{ paddingTop:'env(safe-area-inset-top,0px)' }}>
        <ChangePassword forced />
      </div>
    );
  }

  const renderPage = () => {
    if (currentUser.role === 'admin') {
      switch (activePage) {
        case 'dashboard':     return <AdminDashboard setActivePage={setActivePage} />;
        case 'classes':       return <AdminClasses />;
        case 'teachers':      return <AdminTeachers />;
        case 'students':      return <AdminStudents />;
        case 'announcements': return <AdminAnnouncements />;
        case 'promotion':     return <AdminPromotion setActivePage={setActivePage} />;
        case 'activity':      return <AdminActivity />;
        case 'password':      return <ChangePassword />;
        default:              return <AdminDashboard setActivePage={setActivePage} />;
      }
    }
    if (currentUser.role === 'teacher') {
      switch (activePage) {
        case 'dashboard':     return <TeacherDashboard setActivePage={setActivePage} onOpenClassroom={openClassroom} />;
        case 'classroom':     return <MyClassroomsPage selectedModuleId={selectedModuleId} setSelectedModuleId={setSelectedModuleId} initialTab={classroomTab} />;
        case 'grading':       return <TeacherGrading />;
        case 'reports':       return <TeacherReports />;
        case 'password':      return <ChangePassword />;
        default:              return <TeacherDashboard setActivePage={setActivePage} onOpenClassroom={openClassroom} />;
      }
    }
    if (currentUser.role === 'student') {
      switch (activePage) {
        case 'dashboard':     return <StudentDashboard setActivePage={setActivePage} onOpenClassroom={openClassroom} />;
        case 'classroom':     return <MyClassroomsPage selectedModuleId={selectedModuleId} setSelectedModuleId={setSelectedModuleId} initialTab={classroomTab} />;
        case 'mywork':        return <StudentMyWork />;
        case 'announcements': return <StudentAnnouncements />;
        case 'results':       return <StudentResults />;
        case 'password':      return <ChangePassword />;
        default:              return <StudentDashboard setActivePage={setActivePage} onOpenClassroom={openClassroom} />;
      }
    }
    return null;
  };

  return (
    <Layout activePage={activePage} setActivePage={setActivePage} onNavClick={handleNavClick} onNotificationSelect={handleNotificationSelect}>
      {renderPage()}
    </Layout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <TimeProvider>
        <NotificationProvider>
          <Portal />
        </NotificationProvider>
      </TimeProvider>
    </AuthProvider>
  );
}
