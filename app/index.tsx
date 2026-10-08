import { Redirect } from 'expo-router';
import { useUiState } from '../src/storage/useDocs';

// Because only the tab routes exist, '/' would be unmatched at launch. D19: a cold start reopens the tab that was last
// focused (each tab records itself in `ui.tab`), defaulting to Poses.
export default function Index() {
  const [ui] = useUiState();
  return <Redirect href={ui.tab === 'checklist' ? '/checklist' : '/poses'} />;
}
