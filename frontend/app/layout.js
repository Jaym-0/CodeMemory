import './globals.css';
import { AuthProvider } from '../lib/AuthContext';

export const metadata = {
  title: 'CodeMemory AI — Your software remembers everything.',
  description: 'The intelligent memory layer for your codebase.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className="dark">
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
