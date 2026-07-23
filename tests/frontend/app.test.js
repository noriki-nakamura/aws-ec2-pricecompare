import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fetchMetadata, fetchPricingData, renderError, sortInstances, setupSortHandlers, filterInstances, renderFilters, getFilterState, setupFilterHandlers, resetFilters, setupResetHandler } from '../../frontend/js/app.js';

describe('renderError', () => {
  let container;

  beforeEach(() => {
    container = document.createElement('div');
    container.id = 'error-container';
    container.style.display = 'none';
    document.body.appendChild(container);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('エラーメッセージを #error-container に表示すること', () => {
    renderError('テストエラー');
    expect(container.textContent).toBe('テストエラー');
    expect(container.style.display).toBe('block');
  });

  it('#error-container が存在しない場合でもエラーにならないこと', () => {
    document.body.innerHTML = '';
    expect(() => renderError('メッセージ')).not.toThrow();
  });
});

describe('fetchMetadata', () => {
  beforeEach(() => {
    const container = document.createElement('div');
    container.id = 'error-container';
    container.style.display = 'none';
    document.body.appendChild(container);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('正常時にメタデータオブジェクトを返すこと', async () => {
    const mockMetadata = {
      lastUpdated: '2024-01-15T00:30:00Z',
      regions: [{ code: 'us-east-1', name: 'US East (N. Virginia)' }],
      operatingSystems: ['Linux', 'Windows'],
      instanceFamilies: ['General purpose'],
      totalRecords: 100,
      source: 'AWS Bulk Pricing API',
    };

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockMetadata),
    }));

    const result = await fetchMetadata();
    expect(result).toEqual(mockMetadata);
    expect(fetch).toHaveBeenCalledWith('/data/metadata.json');
  });

  it('HTTP エラー時に null を返しエラーを表示すること', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
    }));

    const result = await fetchMetadata();
    expect(result).toBeNull();
    expect(consoleError).toHaveBeenCalled();
    const container = document.getElementById('error-container');
    expect(container.textContent).toBe('データを取得できませんでした');
  });

  it('ネットワークエラー時に null を返しエラーを表示すること', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network error')));

    const result = await fetchMetadata();
    expect(result).toBeNull();
    expect(consoleError).toHaveBeenCalled();
    const container = document.getElementById('error-container');
    expect(container.textContent).toBe('データを取得できませんでした');
  });
});

describe('fetchPricingData', () => {
  beforeEach(() => {
    const container = document.createElement('div');
    container.id = 'error-container';
    container.style.display = 'none';
    document.body.appendChild(container);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('正常時にインスタンス配列を返すこと', async () => {
    const mockInstances = [
      {
        instanceType: 't3.micro',
        vcpu: 2,
        memory: 1.0,
        pricePerHour: 0.0104,
        operatingSystem: 'Linux',
        instanceFamily: 'General purpose',
      },
    ];

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ region: 'us-east-1', instances: mockInstances }),
    }));

    const result = await fetchPricingData('us-east-1');
    expect(result).toEqual(mockInstances);
    expect(fetch).toHaveBeenCalledWith('/data/us-east-1.json');
  });

  it('HTTP エラー時に空配列を返しエラーを表示すること', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
    }));

    const result = await fetchPricingData('us-west-2');
    expect(result).toEqual([]);
    expect(consoleError).toHaveBeenCalled();
    const container = document.getElementById('error-container');
    expect(container.textContent).toBe('データを取得できませんでした');
  });

  it('ネットワークエラー時に空配列を返しエラーを表示すること', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network error')));

    const result = await fetchPricingData('ap-northeast-1');
    expect(result).toEqual([]);
    expect(consoleError).toHaveBeenCalled();
    const container = document.getElementById('error-container');
    expect(container.textContent).toBe('データを取得できませんでした');
  });

  it('instances フィールドが存在しない場合に空配列を返すこと', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ region: 'us-east-1' }),
    }));

    const result = await fetchPricingData('us-east-1');
    expect(result).toEqual([]);
  });
});


describe('sortInstances', () => {
  const instances = [
    { instanceType: 't3.micro', vcpu: 2, memory: 1.0, pricePerHour: 0.0104 },
    { instanceType: 'm5.large', vcpu: 2, memory: 8.0, pricePerHour: 0.096 },
    { instanceType: 'c5.xlarge', vcpu: 4, memory: 8.0, pricePerHour: 0.17 },
    { instanceType: 'r5.large', vcpu: 2, memory: 16.0, pricePerHour: 0.126 },
  ];

  it('pricePerHour 昇順でソートできること', () => {
    const result = sortInstances(instances, 'pricePerHour', 'asc');
    expect(result[0].instanceType).toBe('t3.micro');
    expect(result[1].instanceType).toBe('m5.large');
    expect(result[2].instanceType).toBe('r5.large');
    expect(result[3].instanceType).toBe('c5.xlarge');
  });

  it('pricePerHour 降順でソートできること', () => {
    const result = sortInstances(instances, 'pricePerHour', 'desc');
    expect(result[0].instanceType).toBe('c5.xlarge');
    expect(result[3].instanceType).toBe('t3.micro');
  });

  it('instanceType で文字列ソート（昇順）ができること', () => {
    const result = sortInstances(instances, 'instanceType', 'asc');
    expect(result[0].instanceType).toBe('c5.xlarge');
    expect(result[1].instanceType).toBe('m5.large');
    expect(result[2].instanceType).toBe('r5.large');
    expect(result[3].instanceType).toBe('t3.micro');
  });

  it('vcpu で数値ソートができること', () => {
    const result = sortInstances(instances, 'vcpu', 'asc');
    // vcpu=2 が3件、vcpu=4 が1件なので、4 は最後
    expect(result[3].vcpu).toBe(4);
  });

  it('memory 降順でソートできること', () => {
    const result = sortInstances(instances, 'memory', 'desc');
    expect(result[0].memory).toBe(16.0);
    expect(result[3].memory).toBe(1.0);
  });

  it('元の配列を変更しないこと（純粋関数）', () => {
    const original = [...instances];
    sortInstances(instances, 'pricePerHour', 'desc');
    expect(instances).toEqual(original);
  });

  it('空配列を渡した場合に空配列を返すこと', () => {
    const result = sortInstances([], 'pricePerHour', 'asc');
    expect(result).toEqual([]);
  });
});

describe('setupSortHandlers', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <table>
        <thead>
          <tr>
            <th data-sort-column="instanceType" aria-sort="none">
              <button type="button" class="sort-button">インスタンスタイプ</button>
            </th>
            <th data-sort-column="vcpu" aria-sort="none">
              <button type="button" class="sort-button">vCPU</button>
            </th>
            <th data-sort-column="memory" aria-sort="none">
              <button type="button" class="sort-button">メモリ</button>
            </th>
            <th data-sort-column="pricePerHour" aria-sort="none">
              <button type="button" class="sort-button">料金</button>
            </th>
          </tr>
        </thead>
      </table>
    `;
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('デフォルトで pricePerHour 昇順の状態を返すこと', () => {
    const state = setupSortHandlers(() => {});
    expect(state.column).toBe('pricePerHour');
    expect(state.direction).toBe('asc');
  });

  it('デフォルトで pricePerHour カラムの aria-sort が ascending になること', () => {
    setupSortHandlers(() => {});
    const priceHeader = document.querySelector('th[data-sort-column="pricePerHour"]');
    expect(priceHeader.getAttribute('aria-sort')).toBe('ascending');
  });

  it('同じカラムをクリックすると方向が切り替わること', () => {
    const onSort = vi.fn();
    setupSortHandlers(onSort);

    const priceButton = document.querySelector('th[data-sort-column="pricePerHour"] .sort-button');
    priceButton.click();

    expect(onSort).toHaveBeenCalledWith({ column: 'pricePerHour', direction: 'desc' });
  });

  it('異なるカラムをクリックすると昇順にリセットされること', () => {
    const onSort = vi.fn();
    setupSortHandlers(onSort);

    const vcpuButton = document.querySelector('th[data-sort-column="vcpu"] .sort-button');
    vcpuButton.click();

    expect(onSort).toHaveBeenCalledWith({ column: 'vcpu', direction: 'asc' });
  });

  it('カラムクリックで aria-sort 属性が更新されること', () => {
    setupSortHandlers(() => {});

    const vcpuButton = document.querySelector('th[data-sort-column="vcpu"] .sort-button');
    vcpuButton.click();

    const vcpuHeader = document.querySelector('th[data-sort-column="vcpu"]');
    const priceHeader = document.querySelector('th[data-sort-column="pricePerHour"]');
    expect(vcpuHeader.getAttribute('aria-sort')).toBe('ascending');
    expect(priceHeader.getAttribute('aria-sort')).toBe('none');
  });
});


describe('filterInstances', () => {
  const instances = [
    { instanceType: 't3.micro', vcpu: 2, memory: 1.0, pricePerHour: 0.0104, region: 'us-east-1', operatingSystem: 'Linux', instanceFamily: 'General purpose' },
    { instanceType: 't3.small', vcpu: 2, memory: 2.0, pricePerHour: 0.0208, region: 'us-east-1', operatingSystem: 'Windows', instanceFamily: 'General purpose' },
    { instanceType: 'm5.large', vcpu: 2, memory: 8.0, pricePerHour: 0.096, region: 'us-west-2', operatingSystem: 'Linux', instanceFamily: 'General purpose' },
    { instanceType: 'c5.xlarge', vcpu: 4, memory: 8.0, pricePerHour: 0.17, region: 'us-east-1', operatingSystem: 'Linux', instanceFamily: 'Compute optimized' },
    { instanceType: 'r5.large', vcpu: 2, memory: 16.0, pricePerHour: 0.126, region: 'ap-northeast-1', operatingSystem: 'Linux', instanceFamily: 'Memory optimized' },
  ];

  it('フィルタ条件がすべて未設定の場合は全件を返すこと', () => {
    const filters = { region: null, operatingSystem: null, instanceFamily: null, searchText: '' };
    const result = filterInstances(instances, filters);
    expect(result).toHaveLength(5);
  });

  it('リージョンでフィルタリングできること', () => {
    const filters = { region: 'us-east-1', operatingSystem: null, instanceFamily: null, searchText: '' };
    const result = filterInstances(instances, filters);
    expect(result).toHaveLength(3);
    expect(result.every(i => i.region === 'us-east-1')).toBe(true);
  });

  it('OS 種別でフィルタリングできること', () => {
    const filters = { region: null, operatingSystem: 'Windows', instanceFamily: null, searchText: '' };
    const result = filterInstances(instances, filters);
    expect(result).toHaveLength(1);
    expect(result[0].instanceType).toBe('t3.small');
  });

  it('インスタンスファミリーでフィルタリングできること', () => {
    const filters = { region: null, operatingSystem: null, instanceFamily: 'Compute optimized', searchText: '' };
    const result = filterInstances(instances, filters);
    expect(result).toHaveLength(1);
    expect(result[0].instanceType).toBe('c5.xlarge');
  });

  it('テキスト検索で大文字小文字を区別せず部分一致でフィルタリングできること', () => {
    const filters = { region: null, operatingSystem: null, instanceFamily: null, searchText: 'T3' };
    const result = filterInstances(instances, filters);
    expect(result).toHaveLength(2);
    expect(result.every(i => i.instanceType.toLowerCase().includes('t3'))).toBe(true);
  });

  it('複数条件を AND で適用すること', () => {
    const filters = { region: 'us-east-1', operatingSystem: 'Linux', instanceFamily: 'General purpose', searchText: '' };
    const result = filterInstances(instances, filters);
    expect(result).toHaveLength(1);
    expect(result[0].instanceType).toBe('t3.micro');
  });

  it('該当なしの場合は空配列を返すこと', () => {
    const filters = { region: 'eu-west-1', operatingSystem: null, instanceFamily: null, searchText: '' };
    const result = filterInstances(instances, filters);
    expect(result).toHaveLength(0);
  });

  it('元の配列を変更しないこと（純粋関数）', () => {
    const original = [...instances];
    filterInstances(instances, { region: 'us-east-1', operatingSystem: null, instanceFamily: null, searchText: '' });
    expect(instances).toEqual(original);
  });

  it('null の instances を渡した場合に空配列を返すこと', () => {
    const filters = { region: null, operatingSystem: null, instanceFamily: null, searchText: '' };
    const result = filterInstances(null, filters);
    expect(result).toEqual([]);
  });

  it('テキスト検索が1文字でもフィルタリングされること', () => {
    const filters = { region: null, operatingSystem: null, instanceFamily: null, searchText: 'c' };
    const result = filterInstances(instances, filters);
    expect(result.every(i => i.instanceType.toLowerCase().includes('c'))).toBe(true);
  });
});

describe('renderFilters', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <select id="region-filter">
        <option value="">すべてのリージョン</option>
      </select>
      <select id="os-filter">
        <option value="">すべての OS</option>
      </select>
      <select id="family-filter">
        <option value="">すべてのファミリー</option>
      </select>
    `;
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  const metadata = {
    lastUpdated: '2024-01-15T00:30:00Z',
    regions: [
      { code: 'us-east-1', name: 'US East (N. Virginia)' },
      { code: 'ap-northeast-1', name: 'Asia Pacific (Tokyo)' },
    ],
    operatingSystems: ['Linux', 'Windows'],
    instanceFamilies: ['General purpose', 'Compute optimized', 'Memory optimized'],
    totalRecords: 100,
    source: 'AWS Bulk Pricing API',
  };

  it('リージョンドロップダウンにオプションが追加されること', () => {
    renderFilters(metadata);
    const regionSelect = document.getElementById('region-filter');
    const options = regionSelect.querySelectorAll('option');
    expect(options).toHaveLength(3); // "すべて" + 2 リージョン
    expect(options[0].value).toBe('');
    expect(options[1].value).toBe('us-east-1');
    expect(options[1].textContent).toBe('US East (N. Virginia)');
    expect(options[2].value).toBe('ap-northeast-1');
    expect(options[2].textContent).toBe('Asia Pacific (Tokyo)');
  });

  it('OS ドロップダウンにオプションが追加されること', () => {
    renderFilters(metadata);
    const osSelect = document.getElementById('os-filter');
    const options = osSelect.querySelectorAll('option');
    expect(options).toHaveLength(3); // "すべて" + 2 OS
    expect(options[1].value).toBe('Linux');
    expect(options[2].value).toBe('Windows');
  });

  it('ファミリードロップダウンにオプションが追加されること', () => {
    renderFilters(metadata);
    const familySelect = document.getElementById('family-filter');
    const options = familySelect.querySelectorAll('option');
    expect(options).toHaveLength(4); // "すべて" + 3 ファミリー
    expect(options[1].value).toBe('General purpose');
    expect(options[2].value).toBe('Compute optimized');
    expect(options[3].value).toBe('Memory optimized');
  });

  it('先頭の「すべて」オプションが保持されること', () => {
    renderFilters(metadata);
    const regionSelect = document.getElementById('region-filter');
    expect(regionSelect.querySelector('option').textContent).toBe('すべてのリージョン');
    expect(regionSelect.querySelector('option').value).toBe('');
  });

  it('metadata が null の場合でもエラーにならないこと', () => {
    expect(() => renderFilters(null)).not.toThrow();
  });
});

describe('getFilterState', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <select id="region-filter">
        <option value="">すべて</option>
        <option value="us-east-1">US East</option>
      </select>
      <select id="os-filter">
        <option value="">すべて</option>
        <option value="Linux">Linux</option>
      </select>
      <select id="family-filter">
        <option value="">すべて</option>
        <option value="General purpose">General purpose</option>
      </select>
      <input type="search" id="search-input" value="">
    `;
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('初期状態では全てのフィルタが未設定であること', () => {
    const state = getFilterState();
    expect(state.region).toBeNull();
    expect(state.operatingSystem).toBeNull();
    expect(state.instanceFamily).toBeNull();
    expect(state.searchText).toBe('');
  });

  it('選択した値が正しく取得されること', () => {
    document.getElementById('region-filter').value = 'us-east-1';
    document.getElementById('os-filter').value = 'Linux';
    document.getElementById('family-filter').value = 'General purpose';
    document.getElementById('search-input').value = 't3';

    const state = getFilterState();
    expect(state.region).toBe('us-east-1');
    expect(state.operatingSystem).toBe('Linux');
    expect(state.instanceFamily).toBe('General purpose');
    expect(state.searchText).toBe('t3');
  });
});

describe('setupFilterHandlers', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <select id="region-filter">
        <option value="">すべて</option>
        <option value="us-east-1">US East</option>
      </select>
      <select id="os-filter">
        <option value="">すべて</option>
        <option value="Linux">Linux</option>
      </select>
      <select id="family-filter">
        <option value="">すべて</option>
        <option value="General purpose">General purpose</option>
      </select>
      <input type="search" id="search-input" value="">
    `;
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('ドロップダウン変更時にコールバックが呼ばれること', () => {
    const onChange = vi.fn();
    setupFilterHandlers(onChange);

    const regionSelect = document.getElementById('region-filter');
    regionSelect.value = 'us-east-1';
    regionSelect.dispatchEvent(new Event('change'));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ region: 'us-east-1' }));
  });

  it('テキスト入力時にコールバックが呼ばれること', () => {
    const onChange = vi.fn();
    setupFilterHandlers(onChange);

    const searchInput = document.getElementById('search-input');
    searchInput.value = 't3';
    searchInput.dispatchEvent(new Event('input'));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ searchText: 't3' }));
  });
});


describe('resetFilters', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <select id="region-filter">
        <option value="">すべて</option>
        <option value="us-east-1">US East</option>
      </select>
      <select id="os-filter">
        <option value="">すべて</option>
        <option value="Linux">Linux</option>
      </select>
      <select id="family-filter">
        <option value="">すべて</option>
        <option value="General purpose">General purpose</option>
      </select>
      <input type="search" id="search-input" value="">
    `;
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('すべてのフィルタ要素を初期状態にリセットすること', () => {
    // 事前にフィルタを設定
    document.getElementById('region-filter').value = 'us-east-1';
    document.getElementById('os-filter').value = 'Linux';
    document.getElementById('family-filter').value = 'General purpose';
    document.getElementById('search-input').value = 't3.micro';

    resetFilters();

    expect(document.getElementById('region-filter').value).toBe('');
    expect(document.getElementById('os-filter').value).toBe('');
    expect(document.getElementById('family-filter').value).toBe('');
    expect(document.getElementById('search-input').value).toBe('');
  });

  it('リセット後の FilterState を返すこと', () => {
    document.getElementById('region-filter').value = 'us-east-1';
    document.getElementById('search-input').value = 'test';

    const state = resetFilters();

    expect(state).toEqual({
      region: null,
      operatingSystem: null,
      instanceFamily: null,
      searchText: '',
    });
  });

  it('DOM 要素が存在しない場合でもエラーにならないこと', () => {
    document.body.innerHTML = '';
    expect(() => resetFilters()).not.toThrow();
  });
});

describe('setupResetHandler', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <select id="region-filter">
        <option value="">すべて</option>
        <option value="us-east-1">US East</option>
      </select>
      <select id="os-filter">
        <option value="">すべて</option>
        <option value="Linux">Linux</option>
      </select>
      <select id="family-filter">
        <option value="">すべて</option>
        <option value="General purpose">General purpose</option>
      </select>
      <input type="search" id="search-input" value="">
      <button type="button" id="reset-filters">リセット</button>
    `;
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('リセットボタンクリック時にフィルタをリセットしコールバックを呼ぶこと', () => {
    const onReset = vi.fn();
    setupResetHandler(onReset);

    // フィルタを設定
    document.getElementById('region-filter').value = 'us-east-1';
    document.getElementById('os-filter').value = 'Linux';
    document.getElementById('search-input').value = 't3';

    // リセットボタンをクリック
    document.getElementById('reset-filters').click();

    expect(onReset).toHaveBeenCalledTimes(1);
    expect(onReset).toHaveBeenCalledWith({
      region: null,
      operatingSystem: null,
      instanceFamily: null,
      searchText: '',
    });

    // DOM もリセットされていること
    expect(document.getElementById('region-filter').value).toBe('');
    expect(document.getElementById('os-filter').value).toBe('');
    expect(document.getElementById('search-input').value).toBe('');
  });

  it('リセットボタンが存在しない場合でもエラーにならないこと', () => {
    document.body.innerHTML = '';
    expect(() => setupResetHandler(() => {})).not.toThrow();
  });
});
