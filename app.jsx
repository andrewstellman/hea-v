const { useState, useEffect, useRef, useCallback, useMemo } = React;

// ============================================================================
// DATA LAYER
// ============================================================================

class DataManager {
  constructor() {
    this.gridPointsMap = null;
    this.dates = null;
    this.herbs = null;
    this.exposureBuckets = new Map();
    this.exposureIndex = null;
    this.loading = false;
    this.error = null;
  }

  async initialize() {
    if (this.gridPointsMap && this.dates && this.exposureIndex) return;

    this.loading = true;
    this.error = null;

    try {
      // Load gridpoints
      const gpResp = await fetch('./data/gridpoints.json');
      const gpData = await gpResp.json();
      this.gridPointsMap = new Map();
      for (const row of gpData.rows) {
        const [pointID, lon, lat] = row;
        const key = gridKey(lon, lat);
        this.gridPointsMap.set(key, pointID);
      }

      // Load dates
      const dResp = await fetch('./data/dates.json');
      this.dates = await dResp.json();

      // Load exposure index
      const exResp = await fetch('./data/exposure/index.json');
      this.exposureIndex = await exResp.json();
    } catch (err) {
      this.error = err.message;
      console.error('Data initialization error:', err);
    } finally {
      this.loading = false;
    }
  }

  async loadExposureBucket(bucketNum) {
    if (this.exposureBuckets.has(bucketNum)) {
      return this.exposureBuckets.get(bucketNum);
    }

    try {
      const resp = await fetch(`./data/exposure/bucket_${String(bucketNum).padStart(3, '0')}.json`);
      const data = await resp.json();
      this.exposureBuckets.set(bucketNum, data);
      return data;
    } catch (err) {
      console.error(`Failed to load bucket ${bucketNum}:`, err);
      return null;
    }
  }

  async loadHerbs() {
    if (this.herbs) return this.herbs;

    try {
      const resp = await fetch('./data/herbs.json');
      this.herbs = await resp.json();
      return this.herbs;
    } catch (err) {
      console.error('Failed to load herbs:', err);
      return null;
    }
  }

  getPointIDFromCoords(lon, lat) {
    const key = gridKey(lon, lat);
    return this.gridPointsMap?.get(key) || null;
  }

  getDateString(dayNum) {
    if (!this.dates || dayNum < 1 || dayNum > this.dates.length) return null;
    return this.dates[dayNum - 1]?.date || null;
  }

  getDayFromDateString(dateStr) {
    if (!this.dates) return null;
    const found = this.dates.find(d => d.date === dateStr);
    return found?.day || null;
  }
}

const dataManager = new DataManager();

// ============================================================================
// MAP COMPONENT
// ============================================================================

function VietnamMap({ points, results, height = '400px' }) {
  const mapRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markersLayerRef = useRef(null);

  useEffect(() => {
    if (!mapRef.current || mapInstanceRef.current) return;

    // Initialize map centered on Vietnam
    const map = L.map(mapRef.current).setView([14.5, 107.5], 6);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18
    }).addTo(map);

    mapInstanceRef.current = map;
    markersLayerRef.current = L.layerGroup().addTo(map);

    return () => {
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mapInstanceRef.current || !markersLayerRef.current) return;
    markersLayerRef.current.clearLayers();

    // Dataset point markers
    if (points && points.length > 0) {
      const bounds = [];
      for (const pt of points) {
        if (pt.lat && pt.lon) {
          const marker = L.circleMarker([pt.lat, pt.lon], {
            radius: 6, fillColor: '#2563eb', color: '#1e40af',
            weight: 1, fillOpacity: 0.7
          });
          marker.bindPopup(`<b>${pt.id || 'Point'}</b><br>Lon: ${pt.lon}<br>Lat: ${pt.lat}`);
          markersLayerRef.current.addLayer(marker);
          bounds.push([pt.lat, pt.lon]);
        }
      }
      if (bounds.length > 0) {
        mapInstanceRef.current.fitBounds(bounds, { padding: [20, 20], maxZoom: 10 });
      }
    }

    // Analysis result markers (color-coded by E4)
    if (results && results.length > 0) {
      const maxE4 = Math.max(...results.map(r => r.E4 || 0), 1);
      const bounds = [];
      for (const r of results) {
        if (r.lat && r.lon) {
          const intensity = Math.min((r.E4 || 0) / maxE4, 1);
          const color = intensity > 0.7 ? '#dc2626' : intensity > 0.3 ? '#f59e0b' : '#22c55e';
          const marker = L.circleMarker([r.lat, r.lon], {
            radius: 4 + intensity * 8, fillColor: color, color: '#333',
            weight: 1, fillOpacity: 0.8
          });
          marker.bindPopup(
            `<b>${r.id || 'Point'}</b><br>` +
            `E4: ${(r.E4 || 0).toFixed(2)}<br>` +
            `NT05: ${r.NT05 || 0}, NT1: ${r.NT1 || 0}<br>` +
            `NT2: ${r.NT2 || 0}, NT5: ${r.NT5 || 0}`
          );
          markersLayerRef.current.addLayer(marker);
          bounds.push([r.lat, r.lon]);
        }
      }
      if (bounds.length > 0) {
        mapInstanceRef.current.fitBounds(bounds, { padding: [20, 20], maxZoom: 10 });
      }
    }
  }, [points, results]);

  // Force Leaflet to recalculate size when container changes
  useEffect(() => {
    if (mapInstanceRef.current) {
      setTimeout(() => mapInstanceRef.current.invalidateSize(), 100);
    }
  });

  return <div ref={mapRef} style={{ height, width: '100%' }} className="rounded-lg border border-gray-200" />;
}

// ============================================================================
// COMPONENTS
// ============================================================================

function LoadingScreen() {
  return (
    <div className="flex items-center justify-center h-screen bg-gradient-to-br from-blue-900 to-blue-700">
      <div className="text-center">
        <div className="animate-spin rounded-full h-16 w-16 border-4 border-white border-t-transparent mx-auto mb-4"></div>
        <h1 className="text-4xl font-bold text-white mb-2">HEA-V</h1>
        <p className="text-blue-100 text-lg">Herbicide Exposure Assessment - Vietnam</p>
        <p className="text-blue-200 mt-4">Loading data...</p>
      </div>
    </div>
  );
}

function StudiesView({ studies, onCreateStudy, onSelectStudy, onDeleteStudy }) {
  const [newStudyName, setNewStudyName] = useState('');

  const handleCreate = () => {
    if (newStudyName.trim()) {
      onCreateStudy(newStudyName);
      setNewStudyName('');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-900 mb-2">Studies</h1>
        <p className="text-gray-600">Create or manage studies for exposure analysis</p>
      </div>

      <div className="bg-white rounded-lg shadow p-6">
        <h2 className="text-lg font-semibold mb-4">Create New Study</h2>
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="Study name"
            value={newStudyName}
            onChange={(e) => setNewStudyName(e.target.value)}
            onKeyPress={(e) => e.key === 'Enter' && handleCreate()}
            className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            onClick={handleCreate}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition"
          >
            Create
          </button>
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-gray-900">My Studies</h2>
        {studies.length === 0 ? (
          <p className="text-gray-500">No studies yet. Create one to get started.</p>
        ) : (
          <div className="grid gap-3">
            {studies.map((study) => (
              <div key={study.id} className="bg-white rounded-lg shadow p-4 flex items-center justify-between hover:shadow-md transition">
                <div className="flex-1 cursor-pointer" onClick={() => onSelectStudy(study.id)}>
                  <h3 className="font-semibold text-gray-900">{study.name}</h3>
                  <p className="text-sm text-gray-500">{study.datasets?.length || 0} datasets • {study.analyses?.length || 0} analyses</p>
                </div>
                <button
                  onClick={() => onDeleteStudy(study.id)}
                  className="ml-2 px-3 py-1 text-red-600 hover:bg-red-50 rounded transition text-sm"
                >
                  Delete
                </button>
                <button
                  onClick={() => onSelectStudy(study.id)}
                  className="ml-2 px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition text-sm"
                >
                  Open
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function DatasetsView({ study, onAddDataset, onEditDataset, onDeleteDataset, onBack }) {
  const [importMode, setImportMode] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({ id: '', lon: '', lat: '', dateIn: '', dateOut: '' });
  const fileInputRef = useRef();

  const handleAddRecord = () => {
    const lon = parseFloat(formData.lon);
    const lat = parseFloat(formData.lat);

    if (!formData.id || !lon || !lat || !formData.dateIn || !formData.dateOut) {
      alert('Please fill all fields');
      return;
    }

    if (lon < 102 || lon > 111 || lat < 8 || lat > 21) {
      alert('Longitude must be 102-111, Latitude must be 8-21');
      return;
    }

    const dateIn = dateToDayNumber(formData.dateIn);
    const dateOut = dateToDayNumber(formData.dateOut);

    if (dateIn < 0 || dateOut < 0 || dateIn > dateOut) {
      alert('Invalid dates. Use MM/DD/YY format, dates 1/1/61-5/7/75');
      return;
    }

    onEditDataset(study.id, {
      ...study,
      datasets: [...(study.datasets || []), { id: formData.id, lon, lat, dateIn, dateOut }]
    });

    setFormData({ id: '', lon: '', lat: '', dateIn: '', dateOut: '' });
    setShowForm(false);
  };

  const handleImportCSV = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const csv = event.target.result;
        const lines = csv.split('\n');
        const headers = lines[0].split(',').map(h => h.trim().toLowerCase());
        const records = [];

        for (let i = 1; i < lines.length; i++) {
          if (!lines[i].trim()) continue;
          const parts = lines[i].split(',').map(p => p.trim());
          const record = {};
          headers.forEach((h, idx) => { record[h] = parts[idx]; });

          const lon = parseFloat(record.lon || record.longitude);
          const lat = parseFloat(record.lat || record.latitude);
          const dateIn = dateToDayNumber(record.datein || record.date_in);
          const dateOut = dateToDayNumber(record.dateout || record.date_out);

          if (record.id && !isNaN(lon) && !isNaN(lat) && dateIn > 0 && dateOut > 0) {
            records.push({ id: record.id, lon, lat, dateIn, dateOut });
          }
        }

        if (records.length > 0) {
          onEditDataset(study.id, {
            ...study,
            datasets: records
          });
          setImportMode(false);
          alert(`Imported ${records.length} records`);
        }
      } catch (err) {
        alert(`Error importing CSV: ${err.message}`);
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6">
      <button onClick={onBack} className="text-blue-600 hover:text-blue-700 font-semibold mb-4">← Back to Studies</button>

      <div>
        <h1 className="text-3xl font-bold text-gray-900 mb-2">{study.name} - Datasets</h1>
        <p className="text-gray-600">Manage location history records</p>
      </div>

      <div className="bg-white rounded-lg shadow p-6 space-y-4">
        <h2 className="text-lg font-semibold">Add Data</h2>
        <div className="flex gap-2">
          <button
            onClick={() => { setShowForm(!showForm); setImportMode(false); }}
            className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition"
          >
            {showForm ? 'Cancel' : 'Add Record'}
          </button>
          <button
            onClick={() => { setImportMode(!importMode); setShowForm(false); }}
            className="px-4 py-2 bg-green-600 text-white rounded hover:bg-green-700 transition"
          >
            {importMode ? 'Cancel' : 'Import CSV'}
          </button>
        </div>

        {showForm && (
          <div className="mt-4 p-4 bg-gray-50 rounded border border-gray-200 space-y-3">
            <input
              placeholder="ID"
              value={formData.id}
              onChange={(e) => setFormData({...formData, id: e.target.value})}
              className="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <input
              placeholder="Longitude (102-111)"
              value={formData.lon}
              onChange={(e) => setFormData({...formData, lon: e.target.value})}
              className="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <input
              placeholder="Latitude (8-21)"
              value={formData.lat}
              onChange={(e) => setFormData({...formData, lat: e.target.value})}
              className="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <input
              placeholder="Date In (MM/DD/YY)"
              value={formData.dateIn}
              onChange={(e) => setFormData({...formData, dateIn: e.target.value})}
              className="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <input
              placeholder="Date Out (MM/DD/YY)"
              value={formData.dateOut}
              onChange={(e) => setFormData({...formData, dateOut: e.target.value})}
              className="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              onClick={handleAddRecord}
              className="w-full px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition"
            >
              Add Record
            </button>
          </div>
        )}

        {importMode && (
          <div className="mt-4 p-4 bg-gray-50 rounded border border-gray-200">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              onChange={handleImportCSV}
              className="w-full"
            />
            <p className="text-xs text-gray-500 mt-2">CSV with headers: ID, Longitude, Latitude, DateIn, DateOut (MM/DD/YY format)</p>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <h2 className="text-lg font-semibold text-gray-900">Current Dataset</h2>
        {study.datasets && study.datasets.length > 0 ? (
          <div className="bg-white rounded-lg shadow overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-100 border-b">
                <tr>
                  <th className="px-4 py-2 text-left">ID</th>
                  <th className="px-4 py-2 text-left">Lon</th>
                  <th className="px-4 py-2 text-left">Lat</th>
                  <th className="px-4 py-2 text-left">Date In</th>
                  <th className="px-4 py-2 text-left">Date Out</th>
                  <th className="px-4 py-2 text-left">Action</th>
                </tr>
              </thead>
              <tbody>
                {study.datasets.map((row, idx) => (
                  <tr key={idx} className="border-b hover:bg-gray-50">
                    <td className="px-4 py-2">{row.id}</td>
                    <td className="px-4 py-2">{row.lon.toFixed(2)}</td>
                    <td className="px-4 py-2">{row.lat.toFixed(2)}</td>
                    <td className="px-4 py-2">{dataManager.getDateString(row.dateIn)}</td>
                    <td className="px-4 py-2">{dataManager.getDateString(row.dateOut)}</td>
                    <td className="px-4 py-2">
                      <button
                        onClick={() => onEditDataset(study.id, {
                          ...study,
                          datasets: study.datasets.filter((_, i) => i !== idx)
                        })}
                        className="text-red-600 hover:text-red-700 text-sm"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-gray-500">No records yet</p>
        )}
      </div>

      {/* Map Preview (FR-DR4) */}
      {study.datasets && study.datasets.length > 0 && (
        <div className="bg-white rounded-lg shadow p-4">
          <h2 className="text-lg font-semibold text-gray-900 mb-3">Map Preview</h2>
          <VietnamMap points={study.datasets} height="400px" />
        </div>
      )}
    </div>
  );
}

function AnalysisView({ study, onBack, onRun, analysisResults, isRunning, progress }) {
  const [params, setParams] = useState({
    halfLife: 30,
    beginDate: 1,
    endDate: 5240,
    agent: ['O', 'P'],
    ctz: [],
    source: [],
    incident: [],
    method: [],
    utmGrid: [],
    gallonsMin: null,
    gallonsMax: null,
    type: [],
    fwac: null,
    missionMin: null,
    missionMax: null
  });

  const [grouping, setGrouping] = useState('ungrouped');
  const [results, setResults] = useState(null);

  const handleRun = () => {
    if (!study.datasets || study.datasets.length === 0) {
      alert('No dataset to analyze');
      return;
    }
    onRun(params, study.datasets, (res) => setResults(res));
  };

  const exportCSV = () => {
    if (!results || results.length === 0) return;
    const headers = Object.keys(results[0]);
    const csv = [headers.join(',')];
    for (const row of results) {
      csv.push(headers.map(h => {
        const v = row[h];
        return typeof v === 'string' && v.includes(',') ? `"${v}"` : v;
      }).join(','));
    }
    const blob = new Blob([csv.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'analysis-results.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <button onClick={onBack} className="text-blue-600 hover:text-blue-700 font-semibold mb-4">← Back to Studies</button>

      <div>
        <h1 className="text-3xl font-bold text-gray-900 mb-2">{study.name} - Analysis</h1>
        <p className="text-gray-600">Configure and run exposure analysis</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white rounded-lg shadow p-6 space-y-4">
            <h2 className="text-lg font-semibold">Parameters</h2>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Half-life (days)</label>
              <input
                type="number"
                min="1"
                value={params.halfLife}
                onChange={(e) => setParams({...params, halfLife: parseInt(e.target.value)})}
                className="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Begin Date</label>
                <input
                  type="text"
                  placeholder="MM/DD/YY"
                  onChange={(e) => {
                    const d = dateToDayNumber(e.target.value);
                    if (d > 0) setParams({...params, beginDate: d});
                  }}
                  className="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">End Date</label>
                <input
                  type="text"
                  placeholder="MM/DD/YY"
                  onChange={(e) => {
                    const d = dateToDayNumber(e.target.value);
                    if (d > 0) setParams({...params, endDate: d});
                  }}
                  className="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Agent</label>
              <div className="space-y-2">
                {['O', 'P', 'B', 'D', 'K', 'T', 'U', 'W'].map((agent) => (
                  <label key={agent} className="flex items-center">
                    <input
                      type="checkbox"
                      checked={params.agent.includes(agent)}
                      onChange={(e) => {
                        const newAgent = e.target.checked
                          ? [...params.agent, agent]
                          : params.agent.filter(a => a !== agent);
                        setParams({...params, agent: newAgent});
                      }}
                      className="mr-2"
                    />
                    Agent {agent}
                  </label>
                ))}
              </div>
            </div>

            <button
              onClick={handleRun}
              disabled={isRunning}
              className="w-full px-4 py-3 bg-green-600 text-white rounded-lg hover:bg-green-700 transition disabled:bg-gray-400 font-semibold"
            >
              {isRunning ? 'Running...' : 'Run Analysis'}
            </button>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow p-6 space-y-4">
          <h2 className="text-lg font-semibold">Results</h2>

          {isRunning && (
            <div>
              <div className="w-full bg-gray-200 rounded-full h-2 mb-2">
                <div
                  className="bg-green-600 h-2 rounded-full transition-all duration-300"
                  style={{ width: `${progress}%` }}
                ></div>
              </div>
              <p className="text-sm text-gray-600">{progress}%</p>
            </div>
          )}

          {results && (
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Group By</label>
                <select
                  value={grouping}
                  onChange={(e) => setGrouping(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="ungrouped">Ungrouped</option>
                  <option value="byId">By ID</option>
                  <option value="byIdLocation">By ID + Location</option>
                  <option value="within05km">Within 0.5km (direct hits)</option>
                  <option value="within1km">Within 1km (direct hits)</option>
                </select>
              </div>

              <p className="text-sm text-gray-600">{results.length} results</p>
              <button
                onClick={exportCSV}
                className="w-full px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition"
              >
                Export CSV
              </button>
            </div>
          )}
        </div>
      </div>

      {results && (
        <>
          {/* Map of results */}
          <div className="bg-white rounded-lg shadow p-4">
            <h2 className="text-lg font-semibold text-gray-900 mb-3">Exposure Map</h2>
            <p className="text-sm text-gray-500 mb-2">Circle size and color indicate relative E4 exposure (green → yellow → red)</p>
            <VietnamMap results={groupResults(results, grouping)} height="500px" />
          </div>

          <div className="bg-white rounded-lg shadow overflow-hidden">
            <div className="p-6 border-b border-gray-200">
              <h2 className="text-lg font-semibold">Results Table</h2>
            </div>
            <ResultsTable results={groupResults(results, grouping)} />
          </div>
        </>
      )}
    </div>
  );
}

function ResultsTable({ results }) {
  if (!results || results.length === 0) {
    return <div className="p-6 text-gray-500">No results</div>;
  }

  const headers = Object.keys(results[0]);

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-gray-100 border-b sticky top-0">
          <tr>
            {headers.map((h) => (
              <th key={h} className="px-4 py-2 text-left font-semibold text-gray-700">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {results.slice(0, 500).map((row, idx) => (
            <tr key={idx} className="border-b hover:bg-gray-50">
              {headers.map((h) => (
                <td key={h} className="px-4 py-2">
                  {typeof row[h] === 'number' ? row[h].toFixed(2) : String(row[h])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {results.length > 500 && (
        <div className="p-4 text-gray-500 text-sm bg-gray-50 border-t">
          Showing 500 of {results.length} results
        </div>
      )}
    </div>
  );
}

function HerbsAnalysisView({ onBack }) {
  const [herbsData, setHerbsData] = useState(null);
  const [filters, setFilters] = useState({});
  const [aggregateBy, setAggregateBy] = useState([]);
  const [results, setResults] = useState(null);

  useEffect(() => {
    dataManager.loadHerbs().then(setHerbsData);
  }, []);

  const applyFilters = () => {
    if (!herbsData) return;

    let filtered = herbsData;
    for (const [key, value] of Object.entries(filters)) {
      if (value && value.length > 0) {
        filtered = filtered.filter(row => value.includes(String(row[key])));
      }
    }

    let grouped = filtered;
    if (aggregateBy.length > 0) {
      const groups = new Map();
      for (const row of filtered) {
        const key = aggregateBy.map(field => row[field]).join('|');
        if (!groups.has(key)) {
          groups.set(key, { count: 0 });
          aggregateBy.forEach((field, idx) => {
            groups.get(key)[field] = row[field];
          });
        }
        groups.get(key).count++;
      }
      grouped = Array.from(groups.values());
    }

    setResults(grouped);
  };

  const getUniqueValues = (field) => {
    if (!herbsData) return [];
    const values = new Set();
    herbsData.forEach(row => {
      if (row[field] !== undefined && row[field] !== null) {
        values.add(String(row[field]));
      }
    });
    return Array.from(values).sort();
  };

  if (!herbsData) {
    return <div className="p-6 text-gray-500">Loading HERBS data...</div>;
  }

  const herbFields = herbsData.length > 0 ? Object.keys(herbsData[0]) : [];

  return (
    <div className="space-y-6">
      <button onClick={onBack} className="text-blue-600 hover:text-blue-700 font-semibold mb-4">← Back to Studies</button>

      <div>
        <h1 className="text-3xl font-bold text-gray-900 mb-2">HERBS File Analysis</h1>
        <p className="text-gray-600">Filter and aggregate HERBS spray mission data</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-white rounded-lg shadow p-6 space-y-4">
            <h2 className="text-lg font-semibold">Filters</h2>
            <div className="space-y-4">
              {herbFields.map((field) => (
                <div key={field}>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{field}</label>
                  <select
                    multiple
                    value={filters[field] || []}
                    onChange={(e) => {
                      const vals = Array.from(e.target.selectedOptions, o => o.value);
                      setFilters({...filters, [field]: vals});
                    }}
                    className="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 h-24"
                  >
                    {getUniqueValues(field).map((val) => (
                      <option key={val} value={val}>{val}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow p-6 space-y-4">
          <h2 className="text-lg font-semibold">Aggregate</h2>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">Group By (select up to 4)</label>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {herbFields.map((field) => (
                <label key={field} className="flex items-center">
                  <input
                    type="checkbox"
                    checked={aggregateBy.includes(field)}
                    onChange={(e) => {
                      const newAgg = e.target.checked
                        ? [...aggregateBy, field].slice(0, 4)
                        : aggregateBy.filter(f => f !== field);
                      setAggregateBy(newAgg);
                    }}
                    className="mr-2"
                    disabled={!aggregateBy.includes(field) && aggregateBy.length >= 4}
                  />
                  {field}
                </label>
              ))}
            </div>
          </div>

          <button
            onClick={applyFilters}
            className="w-full px-4 py-3 bg-green-600 text-white rounded-lg hover:bg-green-700 transition font-semibold"
          >
            Apply & Analyze
          </button>

          {results && (
            <button
              onClick={() => {
                const headers = Object.keys(results[0]);
                const csv = [headers.join(',')];
                for (const row of results) {
                  csv.push(headers.map(h => {
                    const v = row[h];
                    return typeof v === 'string' && v.includes(',') ? `"${v}"` : v;
                  }).join(','));
                }
                const blob = new Blob([csv.join('\n')], { type: 'text/csv' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'herbs-analysis.csv';
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="w-full px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition"
            >
              Export CSV
            </button>
          )}
        </div>
      </div>

      {results && (
        <div className="bg-white rounded-lg shadow overflow-hidden">
          <div className="p-6 border-b border-gray-200">
            <h2 className="text-lg font-semibold">{results.length} records</h2>
          </div>
          <ResultsTable results={results} />
        </div>
      )}
    </div>
  );
}

// ============================================================================
// MAIN APP
// ============================================================================

function App() {
  const [dataReady, setDataReady] = useState(false);
  const [studies, setStudies] = useState([]);
  const [currentPage, setCurrentPage] = useState('studies');
  const [currentStudy, setCurrentStudy] = useState(null);
  const [isAnalysisRunning, setIsAnalysisRunning] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState(0);
  const [analysisResults, setAnalysisResults] = useState(null);

  useEffect(() => {
    dataManager.initialize().then(() => {
      setDataReady(true);
      const saved = localStorage.getItem('heav_studies');
      if (saved) setStudies(JSON.parse(saved));
    });
  }, []);

  const saveStudies = (updated) => {
    setStudies(updated);
    localStorage.setItem('heav_studies', JSON.stringify(updated));
  };

  const createStudy = (name) => {
    const study = { id: Date.now(), name, datasets: [], analyses: [] };
    saveStudies([...studies, study]);
  };

  const selectStudy = (id) => {
    setCurrentStudy(studies.find(s => s.id === id));
    setCurrentPage('datasets');
  };

  const editStudy = (id, updated) => {
    saveStudies(studies.map(s => s.id === id ? updated : s));
    setCurrentStudy(updated);
  };

  const deleteStudy = (id) => {
    if (confirm('Delete this study?')) {
      saveStudies(studies.filter(s => s.id !== id));
    }
  };

  const runAnalysis = async (params, dataset, onResults) => {
    setIsAnalysisRunning(true);
    setAnalysisProgress(0);

    try {
      const results = [];
      const total = dataset.length;

      for (let i = 0; i < dataset.length; i++) {
        const locationRec = dataset[i];
        const pointID = dataManager.getPointIDFromCoords(locationRec.lon, locationRec.lat);

        if (!pointID) continue;

        const bucketNum = Math.floor(pointID / 2000);
        const bucketData = await dataManager.loadExposureBucket(bucketNum);

        if (!bucketData || !bucketData.rows) continue;

        const exposureRecs = bucketData.rows.filter(r => r[EX.PointID] === pointID);
        const result = computeExposureForLocation(
          { ...locationRec, pointID },
          exposureRecs,
          params
        );

        results.push(result);
        setAnalysisProgress(Math.round((i / total) * 100));
      }

      onResults(results);
    } catch (err) {
      console.error('Analysis error:', err);
      alert('Analysis error: ' + err.message);
    } finally {
      setIsAnalysisRunning(false);
    }
  };

  if (!dataReady) return <LoadingScreen />;

  return (
    <div className="flex h-screen bg-gray-50">
      {/* Sidebar */}
      <div className="w-64 bg-blue-900 text-white overflow-y-auto shadow-lg">
        <div className="p-6 border-b border-blue-800">
          <h1 className="text-2xl font-bold">HEA-V</h1>
          <p className="text-xs text-blue-200 mt-1">Herbicide Exposure Assessment</p>
        </div>
        <nav className="p-4 space-y-2">
          <button
            onClick={() => { setCurrentPage('studies'); setCurrentStudy(null); }}
            className={`w-full text-left px-4 py-2 rounded transition ${currentPage === 'studies' ? 'bg-blue-700' : 'hover:bg-blue-800'}`}
          >
            Studies
          </button>
          {currentStudy && (
            <>
              <button
                onClick={() => setCurrentPage('datasets')}
                className={`w-full text-left px-4 py-2 rounded transition ${currentPage === 'datasets' ? 'bg-blue-700' : 'hover:bg-blue-800'}`}
              >
                Datasets
              </button>
              <button
                onClick={() => setCurrentPage('analysis')}
                className={`w-full text-left px-4 py-2 rounded transition ${currentPage === 'analysis' ? 'bg-blue-700' : 'hover:bg-blue-800'}`}
              >
                Analysis
              </button>
            </>
          )}
          <button
            onClick={() => setCurrentPage('herbs')}
            className={`w-full text-left px-4 py-2 rounded transition ${currentPage === 'herbs' ? 'bg-blue-700' : 'hover:bg-blue-800'}`}
          >
            HERBS Analysis
          </button>
        </nav>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-7xl mx-auto p-8">
          {currentPage === 'studies' && (
            <StudiesView
              studies={studies}
              onCreateStudy={createStudy}
              onSelectStudy={selectStudy}
              onDeleteStudy={deleteStudy}
            />
          )}

          {currentPage === 'datasets' && currentStudy && (
            <DatasetsView
              study={currentStudy}
              onEditDataset={editStudy}
              onBack={() => { setCurrentPage('studies'); setCurrentStudy(null); }}
            />
          )}

          {currentPage === 'analysis' && currentStudy && (
            <AnalysisView
              study={currentStudy}
              onBack={() => { setCurrentPage('studies'); setCurrentStudy(null); }}
              onRun={runAnalysis}
              analysisResults={analysisResults}
              isRunning={isAnalysisRunning}
              progress={analysisProgress}
            />
          )}

          {currentPage === 'herbs' && (
            <HerbsAnalysisView
              onBack={() => setCurrentPage('studies')}
            />
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// MOUNT
// ============================================================================

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<App />);
