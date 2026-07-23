/**
 * EC2 Price Compare - メインアプリケーション
 *
 * データ取得、フィルタリング、ソート、レンダリングを行う ES モジュール。
 */

/// <reference path="./types.js" />

/**
 * エラーメッセージを画面上の #error-container 要素に表示する。
 * @param {string} message - 表示するエラーメッセージ
 * @returns {void}
 */
export function renderError(message) {
  const container = document.getElementById('error-container');
  if (container) {
    container.textContent = message;
    container.style.display = 'block';
  }
}

/**
 * メタデータ JSON を取得して返す。
 * 取得失敗時はコンソールにエラーを出力し、renderError でメッセージを表示する。
 * @returns {Promise<Metadata|null>} メタデータオブジェクト、失敗時は null
 */
export async function fetchMetadata() {
  try {
    const response = await fetch('/data/metadata.json');
    if (!response.ok) {
      throw new Error(`HTTP error: ${response.status}`);
    }
    const data = await response.json();
    return data;
  } catch (error) {
    console.error('メタデータの取得に失敗しました:', error);
    renderError('データを取得できませんでした');
    return null;
  }
}

/**
 * 指定リージョンの料金データ JSON を取得してインスタンス配列を返す。
 * 取得失敗時はコンソールにエラーを出力し、renderError でメッセージを表示する。
 * @param {string} region - リージョンコード (e.g., "us-east-1")
 * @returns {Promise<InstancePricing[]>} インスタンス料金配列、失敗時は空配列
 */
export async function fetchPricingData(region) {
  try {
    const response = await fetch(`/data/${region}.json`);
    if (!response.ok) {
      throw new Error(`HTTP error: ${response.status}`);
    }
    const data = await response.json();
    return data.instances || [];
  } catch (error) {
    console.error(`リージョン ${region} の料金データ取得に失敗しました:`, error);
    renderError('データを取得できませんでした');
    return [];
  }
}

/**
 * インスタンス配列を指定カラム・方向でソートした新しい配列を返す。
 * 入力配列は変更しない（純粋関数）。
 * @param {InstancePricing[]} instances - ソート対象のインスタンス配列
 * @param {"instanceType"|"vcpu"|"memory"|"pricePerHour"} column - ソート対象カラム
 * @param {"asc"|"desc"} direction - ソート方向
 * @returns {InstancePricing[]} ソート済みの新しいインスタンス配列
 */
export function sortInstances(instances, column, direction) {
  const sorted = [...instances];
  const modifier = direction === 'asc' ? 1 : -1;

  sorted.sort((a, b) => {
    if (column === 'instanceType') {
      return modifier * a.instanceType.localeCompare(b.instanceType);
    }
    return modifier * (a[column] - b[column]);
  });

  return sorted;
}

/**
 * テーブルヘッダーのソートボタンにクリックイベントハンドラーを設定する。
 * 同じカラムをクリックすると昇順/降順を切り替え、別カラムをクリックすると昇順にリセットする。
 * デフォルトのソート状態は pricePerHour 昇順。
 * @param {function(SortState): void} onSort - ソート状態が変更されたときに呼ばれるコールバック
 * @returns {SortState} 初期ソート状態
 */
export function setupSortHandlers(onSort) {
  /** @type {SortState} */
  const sortState = { column: 'pricePerHour', direction: 'asc' };

  const headers = document.querySelectorAll('th[data-sort-column]');

  headers.forEach((th) => {
    const button = th.querySelector('.sort-button');
    if (!button) return;

    button.addEventListener('click', () => {
      const column = th.getAttribute('data-sort-column');

      if (sortState.column === column) {
        sortState.direction = sortState.direction === 'asc' ? 'desc' : 'asc';
      } else {
        sortState.column = column;
        sortState.direction = 'asc';
      }

      updateAriaSortAttributes(headers, sortState);
      onSort({ ...sortState });
    });
  });

  // デフォルトの aria-sort 属性を設定
  updateAriaSortAttributes(headers, sortState);

  return sortState;
}

/**
 * テーブルヘッダーの aria-sort 属性を現在のソート状態に合わせて更新する。
 * @param {NodeListOf<Element>} headers - テーブルヘッダー要素のリスト
 * @param {SortState} sortState - 現在のソート状態
 * @returns {void}
 */
function updateAriaSortAttributes(headers, sortState) {
  headers.forEach((th) => {
    const column = th.getAttribute('data-sort-column');
    if (column === sortState.column) {
      th.setAttribute('aria-sort', sortState.direction === 'asc' ? 'ascending' : 'descending');
    } else {
      th.setAttribute('aria-sort', 'none');
    }
  });
}

/**
 * インスタンス料金データをテーブルにレンダリングする。
 * データが空の場合は #no-results を表示し、テーブルの tbody をクリアする。
 * @param {InstancePricing[]} instances - 表示するインスタンス料金データの配列
 * @returns {void}
 */
export function renderTable(instances) {
  const table = document.getElementById('pricing-table');
  const noResults = document.getElementById('no-results');
  const tbody = table ? table.querySelector('tbody') : null;

  if (!tbody) {
    return;
  }

  // 既存の行をクリア
  tbody.innerHTML = '';

  if (!instances || instances.length === 0) {
    if (noResults) {
      noResults.hidden = false;
    }
    return;
  }

  // データがある場合は no-results を非表示
  if (noResults) {
    noResults.hidden = true;
  }

  // 各インスタンスの行を作成
  for (const instance of instances) {
    const row = document.createElement('tr');

    const tdType = document.createElement('td');
    tdType.textContent = instance.instanceType;
    row.appendChild(tdType);

    const tdVcpu = document.createElement('td');
    tdVcpu.textContent = instance.vcpu;
    row.appendChild(tdVcpu);

    const tdMemory = document.createElement('td');
    tdMemory.textContent = instance.memory;
    row.appendChild(tdMemory);

    const tdPrice = document.createElement('td');
    tdPrice.textContent = instance.pricePerHour.toFixed(4);
    row.appendChild(tdPrice);

    tbody.appendChild(row);
  }
}

/**
 * インスタンス配列をフィルタ条件で絞り込み、条件に合致するインスタンスのみを返す。
 * すべての条件は AND で適用される。入力配列は変更しない（純粋関数）。
 * @param {InstancePricing[]} instances - フィルタ対象のインスタンス配列
 * @param {FilterState} filters - フィルタ条件
 * @returns {InstancePricing[]} フィルタ済みの新しいインスタンス配列
 */
export function filterInstances(instances, filters) {
  if (!instances) {
    return [];
  }

  return instances.filter((instance) => {
    // リージョンフィルタ
    if (filters.region && instance.region !== filters.region) {
      return false;
    }

    // OS フィルタ
    if (filters.operatingSystem && instance.operatingSystem !== filters.operatingSystem) {
      return false;
    }

    // インスタンスファミリーフィルタ
    if (filters.instanceFamily && instance.instanceFamily !== filters.instanceFamily) {
      return false;
    }

    // テキスト検索フィルタ（大文字小文字を区別しない部分一致）
    if (filters.searchText && filters.searchText.length > 0) {
      const searchLower = filters.searchText.toLowerCase();
      if (!instance.instanceType.toLowerCase().includes(searchLower)) {
        return false;
      }
    }

    return true;
  });
}

/**
 * メタデータからフィルタ用ドロップダウンのオプションを生成・設定する。
 * 各ドロップダウンの先頭にある「すべて」オプションは保持する。
 * @param {Metadata} metadata - メタデータオブジェクト
 * @returns {void}
 */
export function renderFilters(metadata) {
  if (!metadata) {
    return;
  }

  // リージョンフィルタ
  const regionSelect = document.getElementById('region-filter');
  if (regionSelect && metadata.regions) {
    // 先頭の「すべて」オプションを保持
    const firstOption = regionSelect.querySelector('option');
    regionSelect.innerHTML = '';
    if (firstOption) {
      regionSelect.appendChild(firstOption);
    }
    for (const region of metadata.regions) {
      const option = document.createElement('option');
      option.value = region.code;
      option.textContent = region.name;
      regionSelect.appendChild(option);
    }
  }

  // OS フィルタ
  const osSelect = document.getElementById('os-filter');
  if (osSelect && metadata.operatingSystems) {
    const firstOption = osSelect.querySelector('option');
    osSelect.innerHTML = '';
    if (firstOption) {
      osSelect.appendChild(firstOption);
    }
    for (const os of metadata.operatingSystems) {
      const option = document.createElement('option');
      option.value = os;
      option.textContent = os;
      osSelect.appendChild(option);
    }
  }

  // インスタンスファミリーフィルタ
  const familySelect = document.getElementById('family-filter');
  if (familySelect && metadata.instanceFamilies) {
    const firstOption = familySelect.querySelector('option');
    familySelect.innerHTML = '';
    if (firstOption) {
      familySelect.appendChild(firstOption);
    }
    for (const family of metadata.instanceFamilies) {
      const option = document.createElement('option');
      option.value = family;
      option.textContent = family;
      familySelect.appendChild(option);
    }
  }
}

/**
 * フィルタ UI の現在の状態を取得して FilterState オブジェクトとして返す。
 * @returns {FilterState} 現在のフィルタ状態
 */
export function getFilterState() {
  const regionSelect = document.getElementById('region-filter');
  const osSelect = document.getElementById('os-filter');
  const familySelect = document.getElementById('family-filter');
  const searchInput = document.getElementById('search-input');

  return {
    region: regionSelect && regionSelect.value ? regionSelect.value : null,
    operatingSystem: osSelect && osSelect.value ? osSelect.value : null,
    instanceFamily: familySelect && familySelect.value ? familySelect.value : null,
    searchText: searchInput ? searchInput.value : '',
  };
}

/**
 * フィルタ UI のイベントリスナーを設定する。
 * ドロップダウンの change イベントと検索フィールドの input イベントで
 * コールバックにフィルタ状態を渡す。
 * @param {function(FilterState): void} onChange - フィルタ状態が変更されたときに呼ばれるコールバック
 * @returns {void}
 */
export function setupFilterHandlers(onChange) {
  const regionSelect = document.getElementById('region-filter');
  const osSelect = document.getElementById('os-filter');
  const familySelect = document.getElementById('family-filter');
  const searchInput = document.getElementById('search-input');

  const handleChange = () => {
    const state = getFilterState();
    onChange(state);
  };

  if (regionSelect) {
    regionSelect.addEventListener('change', handleChange);
  }
  if (osSelect) {
    osSelect.addEventListener('change', handleChange);
  }
  if (familySelect) {
    familySelect.addEventListener('change', handleChange);
  }
  if (searchInput) {
    searchInput.addEventListener('input', handleChange);
  }
}

/**
 * メタデータから最終更新日時を画面とフッターに反映する。
 * @param {Metadata} metadata - メタデータオブジェクト
 * @returns {void}
 */
export function updateLastUpdated(metadata) {
  if (!metadata || !metadata.lastUpdated) {
    return;
  }

  const lastUpdatedEl = document.getElementById('last-updated');
  if (lastUpdatedEl) {
    const timeEl = lastUpdatedEl.querySelector('time');
    if (timeEl) {
      timeEl.setAttribute('datetime', metadata.lastUpdated);
      timeEl.textContent = metadata.lastUpdated;
    } else {
      lastUpdatedEl.textContent = `最終更新: ${metadata.lastUpdated}`;
    }
  }

  const footerUpdatedEl = document.getElementById('footer-updated');
  if (footerUpdatedEl) {
    footerUpdatedEl.textContent = `最終取得日時: ${metadata.lastUpdated}`;
  }
}

/**
 * すべてのフィルタ UI を初期状態にリセットする。
 * 各ドロップダウンと検索フィールドの値をクリアし、リセット後のフィルタ状態を返す。
 * @returns {FilterState} リセット後のフィルタ状態
 */
export function resetFilters() {
  const regionSelect = document.getElementById('region-filter');
  const osSelect = document.getElementById('os-filter');
  const familySelect = document.getElementById('family-filter');
  const searchInput = document.getElementById('search-input');

  if (regionSelect) {
    regionSelect.value = '';
  }
  if (osSelect) {
    osSelect.value = '';
  }
  if (familySelect) {
    familySelect.value = '';
  }
  if (searchInput) {
    searchInput.value = '';
  }

  return {
    region: null,
    operatingSystem: null,
    instanceFamily: null,
    searchText: '',
  };
}

/**
 * リセットボタンにクリックイベントハンドラーを設定する。
 * クリック時に resetFilters() を呼び出し、結果を onReset コールバックに渡す。
 * @param {function(FilterState): void} onReset - リセット後のフィルタ状態を受け取るコールバック
 * @returns {void}
 */
export function setupResetHandler(onReset) {
  const resetButton = document.getElementById('reset-filters');

  if (resetButton) {
    resetButton.addEventListener('click', () => {
      const state = resetFilters();
      onReset(state);
    });
  }
}

// --- アプリケーション状態 ---

/** @type {InstancePricing[]} 現在のリージョンから取得した全インスタンスデータ */
let currentInstances = [];

/** @type {SortState} 現在のソート状態 */
let currentSort = { column: 'pricePerHour', direction: 'asc' };

/** @type {string|null} 現在選択中のリージョンコード */
let currentRegion = null;

/**
 * 現在のフィルタ・ソート状態に基づいてテーブルを再描画する。
 * @returns {void}
 */
function applyFiltersAndRender() {
  const filters = getFilterState();
  const filtered = filterInstances(currentInstances, filters);
  const sorted = sortInstances(filtered, currentSort.column, currentSort.direction);
  renderTable(sorted);
}

/**
 * 指定リージョンの料金データを取得し、テーブルを描画する。
 * @param {string} region - リージョンコード
 * @returns {Promise<void>}
 */
async function loadRegionData(region) {
  currentRegion = region;
  currentInstances = await fetchPricingData(region);
  applyFiltersAndRender();
}

/**
 * アプリケーションの初期化処理。
 * メタデータ取得 → フィルタ UI レンダリング → デフォルトリージョンのデータ取得 → テーブルレンダリングの流れを実行する。
 * @returns {Promise<void>}
 */
export async function init() {
  const metadata = await fetchMetadata();

  if (!metadata) {
    return;
  }

  // メタデータの最終更新日時を表示
  updateLastUpdated(metadata);

  // フィルタ UI を構築
  renderFilters(metadata);

  // デフォルトリージョン: メタデータの最初のリージョン
  const defaultRegion =
    metadata.regions && metadata.regions.length > 0
      ? metadata.regions[0].code
      : null;

  if (defaultRegion) {
    // リージョンフィルタのデフォルト値を設定
    const regionSelect = document.getElementById('region-filter');
    if (regionSelect) {
      regionSelect.value = defaultRegion;
    }

    // デフォルトリージョンのデータを取得して表示
    await loadRegionData(defaultRegion);
  }

  // ソートハンドラーを設定
  setupSortHandlers((sortState) => {
    currentSort = sortState;
    applyFiltersAndRender();
  });

  // フィルタハンドラーを設定
  setupFilterHandlers(async (filterState) => {
    // リージョンフィルタが変更された場合、新しいリージョンのデータを取得
    if (filterState.region && filterState.region !== currentRegion) {
      await loadRegionData(filterState.region);
    } else if (!filterState.region && currentRegion) {
      // リージョンが「すべて」に戻された場合はデフォルトリージョンを再取得
      if (defaultRegion) {
        await loadRegionData(defaultRegion);
      }
    } else {
      applyFiltersAndRender();
    }
  });

  // リセットハンドラーを設定
  setupResetHandler(async (resetState) => {
    // デフォルトリージョンのデータを再取得
    if (defaultRegion) {
      const regionSelect = document.getElementById('region-filter');
      if (regionSelect) {
        regionSelect.value = defaultRegion;
      }
      await loadRegionData(defaultRegion);
    } else {
      currentInstances = [];
      applyFiltersAndRender();
    }
  });
}

// ブラウザ環境でページ読み込み時に自動初期化
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('DOMContentLoaded', init);
}
