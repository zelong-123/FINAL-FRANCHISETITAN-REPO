import { createContext, useContext } from 'react';

/** True inside a loading view (components/SkeletonView.jsx): numbers do not count up and charts draw their shape only. */
export const SkeletonContext = createContext(false);
export const useSkeleton = () => useContext(SkeletonContext);
