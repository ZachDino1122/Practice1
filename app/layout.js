import './globals.css';

export const metadata = {
  title: 'My tasks',
  description: 'Tasks with deadlines, repeats and a calendar',
  icons: { icon: 'data:,' },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
