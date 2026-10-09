// Guards the custom checklist list. Nothing else in the app catches a render error, and the app reopens the last tab, so one error in the
// custom list would crash on every launch with the Event-screen toggle out of reach. On the first error this shows the native list
// (`fallback`) and stores Native as the list mode, so the phone stays on Native for good.
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { getDefaultChecklistListModeStore } from '../../storage/checklistListMode';

export class ListErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.warn('custom checklist list failed, switching to the native list', error, info.componentStack);
    getDefaultChecklistListModeStore().set('native');
  }

  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
