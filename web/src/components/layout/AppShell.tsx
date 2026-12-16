import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Drawer } from '@heroui/react';
import { useAuth } from '../../lib/authContext.js';
import { CommandPalette } from './CommandPalette.js';
import { Sidebar } from './Sidebar.js';
import { TopNavbar } from './TopNavbar.js';

export function AppShell({
  children,
  showSidebar = false,
}: {
  children: React.ReactNode;
  showSidebar?: boolean;
}) {
  const { guildId } = useParams();
  const { setActiveGuildId } = useAuth();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    setActiveGuildId(guildId ?? null);
  }, [guildId, setActiveGuildId]);

  useEffect(() => {
    const handler = () => setPaletteOpen(true);
    window.addEventListener('nb-open-palette', handler);
    return () => window.removeEventListener('nb-open-palette', handler);
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <TopNavbar
        showSidebarToggle={showSidebar}
        onToggleMobileNav={() => setMobileNavOpen(true)}
        onOpenPalette={() => setPaletteOpen(true)}
      />

      <div className="mx-auto flex w-full max-w-[1600px] flex-1">
        {showSidebar && (
          <aside className="hidden lg:block w-64 shrink-0 border-e border-border bg-surface/40">
            <div className="sticky top-16 max-h-[calc(100vh-4rem)] overflow-y-auto">
              <Sidebar />
            </div>
          </aside>
        )}

        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>

      {showSidebar && (
        <Drawer.Backdrop
          isOpen={mobileNavOpen}
          onOpenChange={setMobileNavOpen}
          isDismissable
        >
          <Drawer.Content placement="left" className="w-72 bg-overlay p-0">
            <Drawer.Dialog>
              <Drawer.Header className="border-b border-border px-4 py-3">
                <Drawer.Heading className="text-base font-bold">NightBot Menu</Drawer.Heading>
              </Drawer.Header>
              <Drawer.Body className="overflow-y-auto p-1">
                <Sidebar onNavigate={() => setMobileNavOpen(false)} />
              </Drawer.Body>
            </Drawer.Dialog>
          </Drawer.Content>
        </Drawer.Backdrop>
      )}

      <CommandPalette isOpen={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
