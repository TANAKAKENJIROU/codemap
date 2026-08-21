import { useCallback, useMemo } from 'react';
import { useLocalStorage } from '../../../shared/hooks/useLocalStorage';

/** Expand (children) + hide (self) state - persisted as string[]. */
export function useDiagramState(storageKey = 'codemap-expanded-nodes') {
  const [expandedList, setExpandedList] = useLocalStorage<string[]>(storageKey, []);
  const [hiddenList, setHiddenList] = useLocalStorage<string[]>(`${storageKey}-hidden`, []);

  const expandedNodes = useMemo(() => new Set(Array.isArray(expandedList) ? expandedList : []), [expandedList]);
  const hiddenNodes = useMemo(() => new Set(Array.isArray(hiddenList) ? hiddenList : []), [hiddenList]);

  const isExpanded = useCallback((nodeId: string) => expandedNodes.has(nodeId), [expandedNodes]);
  const isHidden = useCallback((nodeId: string) => hiddenNodes.has(nodeId), [hiddenNodes]);

  const toggleNode = useCallback(
    (nodeId: string) => {
      setExpandedList((prev) => {
        const list = Array.isArray(prev) ? prev : [];
        return list.includes(nodeId) ? list.filter((id) => id !== nodeId) : [...list, nodeId];
      });
    },
    [setExpandedList],
  );

  /** Front - : fold node into its parent (hide subtree) */
  const hideIntoParent = useCallback(
    (nodeId: string) => {
      setHiddenList((prev) => {
        const list = Array.isArray(prev) ? prev : [];
        return list.includes(nodeId) ? list : [...list, nodeId];
      });
    },
    [setHiddenList],
  );

  /** Front + on parent: restore children previously folded into it */
  const unhideNodes = useCallback(
    (nodeIds: string[]) => {
      if (!nodeIds.length) return;
      const drop = new Set(nodeIds);
      setHiddenList((prev) => (Array.isArray(prev) ? prev : []).filter((id) => !drop.has(id)));
    },
    [setHiddenList],
  );

  const toggleHidden = useCallback(
    (nodeId: string) => {
      setHiddenList((prev) => {
        const list = Array.isArray(prev) ? prev : [];
        return list.includes(nodeId) ? list.filter((id) => id !== nodeId) : [...list, nodeId];
      });
    },
    [setHiddenList],
  );

  const expandNode = useCallback(
    (nodeId: string) => {
      setExpandedList((prev) => {
        const list = Array.isArray(prev) ? prev : [];
        return list.includes(nodeId) ? list : [...list, nodeId];
      });
    },
    [setExpandedList],
  );

  const expandAll = useCallback(
    (nodeIds: string[]) => {
      setExpandedList(Array.from(new Set(nodeIds)));
    },
    [setExpandedList],
  );

  /** Merge new node IDs into the expand set without removing existing ones. */
  const expandNewIds = useCallback(
    (nodeIds: string[]) => {
      setExpandedList((prev) => {
        const list = Array.isArray(prev) ? prev : [];
        const set = new Set(list);
        let changed = false;
        for (const id of nodeIds) {
          if (!set.has(id)) {
            set.add(id);
            changed = true;
          }
        }
        return changed ? Array.from(set) : list;
      });
    },
    [setExpandedList],
  );

  const collapseAll = useCallback(() => {
    setExpandedList([]);
  }, [setExpandedList]);

  const clearHidden = useCallback(() => {
    setHiddenList([]);
  }, [setHiddenList]);

  const expandAllRecursive = useCallback(
    (nodeId: string, allNodeIds: string[]) => {
      setExpandedList((prev) => {
        const list = Array.isArray(prev) ? prev : [];
        const related = allNodeIds.filter(
          (id) => id === nodeId || id.startsWith(`${nodeId}::`) || id.startsWith(`${nodeId}-`),
        );
        return Array.from(new Set([...list, nodeId, ...related]));
      });
    },
    [setExpandedList],
  );

  const collapseAllRecursive = useCallback(
    (nodeId: string, allNodeIds: string[]) => {
      const related = new Set(
        allNodeIds.filter(
          (id) => id === nodeId || id.startsWith(`${nodeId}::`) || id.startsWith(`${nodeId}-`),
        ),
      );
      setExpandedList((prev) => (Array.isArray(prev) ? prev : []).filter((id) => !related.has(id)));
    },
    [setExpandedList],
  );

  /** Drop expand/hide entries that belonged to unchecked (removed) files. */
  const pruneFilePaths = useCallback(
    (filePaths: string[]) => {
      if (!filePaths.length) return;
      const prefixes = filePaths.map((p) => `${p}::`);
      const belongs = (id: string) =>
        filePaths.some((p) => id === p) || prefixes.some((pre) => id.startsWith(pre));
      setExpandedList((prev) => (Array.isArray(prev) ? prev : []).filter((id) => !belongs(id)));
      setHiddenList((prev) => (Array.isArray(prev) ? prev : []).filter((id) => !belongs(id)));
    },
    [setExpandedList, setHiddenList],
  );

  return {
    expandedNodes,
    expandedList,
    hiddenNodes,
    hiddenList,
    isExpanded,
    isHidden,
    toggleNode,
    toggleHidden,
    hideIntoParent,
    unhideNodes,
    expandNode,
    expandAll,
    expandNewIds,
    collapseAll,
    clearHidden,
    expandAllRecursive,
    collapseAllRecursive,
    pruneFilePaths,
  };
}
