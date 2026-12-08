import React, { useContext, useEffect, useMemo, useState } from 'react';
import {
  APILoadingStatus,
  APIProviderContext,
  AdvancedMarker,
  Circle,
  InfoWindow,
  Map as GoogleMap,
  MapMouseEvent,
  Pin,
  useAdvancedMarkerRef,
  useApiIsLoaded,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import { Compass, Crosshair, MapPin, Navigation } from 'lucide-react';
import type { AttendanceRecord } from '../types';
import { toKhmerNum } from '../utils/khmer';

interface SchoolLocationMapProps {
  mode: 'attendance' | 'picker';
  schoolName: string;
  schoolLat: number;
  schoolLon: number;
  maxDistMeters: number;
  userLat?: number | null;
  userLon?: number | null;
  distIn?: number | null;
  recentAttendance?: AttendanceRecord[];
  onPickLocation?: (lat: number, lon: number) => void;
  onRefreshGps?: () => void;
  heightClass?: string;
}

function MapCameraSync({
  focusTarget,
  focusSeq,
}: {
  focusTarget: { lat: number; lng: number } | null;
  focusSeq: number;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map || !focusTarget || focusSeq === 0) return;
    map.panTo(focusTarget);
    if ((map.getZoom() || 0) < 16) {
      map.setZoom(17);
    }
  }, [map, focusTarget, focusSeq]);

  return null;
}

function CheckinPointMarker({
  record,
  isSelected,
  onSelect,
  onClose,
}: {
  record: AttendanceRecord;
  isSelected: boolean;
  onSelect: () => void;
  onClose: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const isCheckIn = record.type === 'ចូល';

  if (typeof record.lat !== 'number' || typeof record.lon !== 'number') return null;

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: record.lat, lng: record.lon }}
        title={`${record.employee} — ${record.session} (${record.type})`}
        onClick={onSelect}
      >
        <div
          className={`w-4 h-4 rounded-full border-2 border-white shadow-md cursor-pointer transition-transform hover:scale-125 ${
            isCheckIn ? 'bg-emerald-600' : 'bg-amber-500'
          }`}
        />
      </AdvancedMarker>
      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={230} onCloseClick={onClose}>
          <div className="text-xs space-y-1 font-siemreap text-slate-800 p-0.5">
            <div className="font-bold text-slate-900">{record.employee}</div>
            <div>
              {record.session} ({record.type})
            </div>
            <div className="font-mono-num text-[11px] text-slate-600">
              {record.date} • {record.time}
            </div>
            <div className="font-bold text-blue-700">
              ចម្ងាយ៖ {record.distance || '0 m'} • {record.status}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function SchoolLocationMapInner({
  mode,
  schoolName,
  schoolLat,
  schoolLon,
  maxDistMeters,
  userLat,
  userLon,
  distIn,
  recentAttendance = [],
  onPickLocation,
  onRefreshGps,
  heightClass,
}: SchoolLocationMapProps) {
  const isLoaded = useApiIsLoaded();
  const loadingStatus = useApiLoadingStatus();

  const [schoolMarkerRef, schoolMarker] = useAdvancedMarkerRef();
  const [userMarkerRef, userMarker] = useAdvancedMarkerRef();

  const [openInfo, setOpenInfo] = useState<'school' | 'user' | string | null>(
    mode === 'attendance' ? null : 'school'
  );
  const [focusTarget, setFocusTarget] = useState<{ lat: number; lng: number } | null>(null);
  const [focusSeq, setFocusSeq] = useState(0);

  const safeSchoolLat = Number.isFinite(schoolLat) ? schoolLat : 13.6815;
  const safeSchoolLon = Number.isFinite(schoolLon) ? schoolLon : 104.0412;
  const safeRadius = Math.max(10, Number(maxDistMeters) || 150);

  const hasUserGps =
    typeof userLat === 'number' &&
    Number.isFinite(userLat) &&
    typeof userLon === 'number' &&
    Number.isFinite(userLon);

  const isInsideGeofence =
    typeof distIn === 'number' && Number.isFinite(distIn) ? distIn <= safeRadius : true;

  const mapCheckinMarkers = useMemo(() => {
    const seenKeys: Record<string, boolean> = {};
    const list: AttendanceRecord[] = [];
    for (const r of recentAttendance) {
      if (typeof r.lat !== 'number' || typeof r.lon !== 'number') continue;
      if (!Number.isFinite(r.lat) || !Number.isFinite(r.lon)) continue;
      const dedupeKey = `${r.employee}|${r.date}|${r.type}|${r.lat.toFixed(5)}|${r.lon.toFixed(5)}`;
      if (seenKeys[dedupeKey]) continue;
      seenKeys[dedupeKey] = true;
      list.push(r);
      if (list.length >= 15) break;
    }
    return list;
  }, [recentAttendance]);

  const handleMapClick = (ev: MapMouseEvent) => {
    if (mode !== 'picker' || !onPickLocation) return;
    const latLng = ev.detail.latLng;
    if (!latLng) return;
    onPickLocation(Number(latLng.lat.toFixed(6)), Number(latLng.lng.toFixed(6)));
  };

  if (
    loadingStatus === APILoadingStatus.FAILED ||
    loadingStatus === APILoadingStatus.AUTH_FAILURE
  ) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 space-y-1.5">
        <div className="font-bold flex items-center gap-1.5">
          <MapPin className="w-4 h-4 text-amber-700" />
          <span>មិនអាចផ្ទុកផែនទី Google Maps បាននៅពេលនេះទេ</span>
        </div>
        <div className="font-mono-num text-[11px] text-amber-800">
          កូអរដោនេសាលា៖ {safeSchoolLat.toFixed(6)}, {safeSchoolLon.toFixed(6)} (រង្វង់អនុញ្ញាត{' '}
          {toKhmerNum(safeRadius)} m)
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setFocusTarget({ lat: safeSchoolLat, lng: safeSchoolLon });
              setFocusSeq((s) => s + 1);
              setOpenInfo('school');
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 font-bold hover:bg-blue-100"
          >
            <Compass className="w-3.5 h-3.5" />
            <span>ទីតាំងសាលា</span>
          </button>

          {mode === 'attendance' && hasUserGps && (
            <button
              type="button"
              onClick={() => {
                setFocusTarget({ lat: userLat as number, lng: userLon as number });
                setFocusSeq((s) => s + 1);
                setOpenInfo('user');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold hover:bg-emerald-100"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>ទីតាំងខ្ញុំ</span>
            </button>
          )}

          {mode === 'attendance' && onRefreshGps && (
            <button
              type="button"
              onClick={onRefreshGps}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-300 text-slate-700 font-semibold hover:bg-slate-200"
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>ស្វែងរក GPS ថ្មី</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-[11px]">
          {mode === 'picker' ? (
            <span className="text-blue-800 font-semibold">
              ចុចលើផែនទី ឬអូសម្ជុលពណ៌ខៀវ ដើម្បីកំណត់ទីតាំងសាលា
            </span>
          ) : hasUserGps ? (
            <span
              className={`px-2 py-0.5 rounded-lg font-bold border ${
                isInsideGeofence
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {isInsideGeofence
                ? `ក្នុងរង្វង់អនុញ្ញាត (${toKhmerNum(distIn ?? 0)} m)`
                : `ក្រៅរង្វង់អនុញ្ញាត (${toKhmerNum(distIn ?? 0)} m > ${toKhmerNum(safeRadius)} m)`}
            </span>
          ) : (
            <span className="text-slate-500">រង្វង់អនុញ្ញាត {toKhmerNum(safeRadius)} m</span>
          )}
        </div>
      </div>

      {/* Explicit Height Container (CF2) */}
      <div
        className={`relative w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 ${
          heightClass || (mode === 'picker' ? 'h-[240px]' : 'h-[310px]')
        }`}
      >
        {!isLoaded && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-500 z-10 pointer-events-none bg-slate-100/80">
            កំពុងផ្ទុកផែនទី Google Maps...
          </div>
        )}

        <GoogleMap
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          defaultCenter={{ lat: safeSchoolLat, lng: safeSchoolLon }}
          defaultZoom={17}
          gestureHandling="greedy"
          streetViewControl={false}
          mapTypeControl={true}
          onClick={handleMapClick}
          style={{ width: '100%', height: '100%' }}
        >
          <MapCameraSync focusTarget={focusTarget} focusSeq={focusSeq} />

          {/* Geofence Perimeter Circle */}
          <Circle
            center={{ lat: safeSchoolLat, lng: safeSchoolLon }}
            radius={safeRadius}
            strokeColor={isInsideGeofence ? '#1d4ed8' : '#dc2626'}
            strokeOpacity={0.85}
            strokeWeight={2}
            fillColor={isInsideGeofence ? '#3b82f6' : '#ef4444'}
            fillOpacity={0.14}
            clickable={mode === 'picker'}
            onClick={(e) => {
              if (mode === 'picker' && onPickLocation && e.latLng) {
                onPickLocation(Number(e.latLng.lat().toFixed(6)), Number(e.latLng.lng().toFixed(6)));
              }
            }}
          />

          {/* School HQ Marker */}
          <AdvancedMarker
            ref={schoolMarkerRef}
            position={{ lat: safeSchoolLat, lng: safeSchoolLon }}
            draggable={mode === 'picker'}
            onDragEnd={(e) => {
              if (mode === 'picker' && onPickLocation && e.latLng) {
                onPickLocation(Number(e.latLng.lat().toFixed(6)), Number(e.latLng.lng().toFixed(6)));
              }
            }}
            onClick={() => setOpenInfo('school')}
            title={schoolName}
          >
            <Pin background="#1d4ed8" borderColor="#1e3a8a" glyphColor="#ffffff" scale={1.15}>
              🏫
            </Pin>
          </AdvancedMarker>

          {openInfo === 'school' && schoolMarker && (
            <InfoWindow
              anchor={schoolMarker}
              maxWidth={240}
              onCloseClick={() => setOpenInfo(null)}
            >
              <div className="text-xs space-y-1 font-siemreap text-slate-800 p-0.5">
                <div className="font-bold text-blue-900">🏫 {schoolName}</div>
                <div className="font-mono-num text-[11px] text-slate-600">
                  {safeSchoolLat.toFixed(6)}, {safeSchoolLon.toFixed(6)}
                </div>
                <div className="text-slate-700">
                  រង្វង់អនុញ្ញាត៖ <b>{toKhmerNum(safeRadius)} ម៉ែត្រ</b>
                </div>
              </div>
            </InfoWindow>
          )}

          {/* User Current GPS Marker (Attendance Mode) */}
          {mode === 'attendance' && hasUserGps && (
            <>
              <AdvancedMarker
                ref={userMarkerRef}
                position={{ lat: userLat as number, lng: userLon as number }}
                onClick={() => setOpenInfo('user')}
                title="ទីតាំង GPS បច្ចុប្បន្នរបស់អ្នក"
              >
                <Pin
                  background={isInsideGeofence ? '#059669' : '#d97706'}
                  borderColor={isInsideGeofence ? '#065f46' : '#92400e'}
                  glyphColor="#ffffff"
                  scale={1.05}
                >
                  📍
                </Pin>
              </AdvancedMarker>
              {openInfo === 'user' && userMarker && (
                <InfoWindow
                  anchor={userMarker}
                  maxWidth={230}
                  onCloseClick={() => setOpenInfo(null)}
                >
                  <div className="text-xs space-y-1 font-siemreap text-slate-800 p-0.5">
                    <div className="font-bold text-emerald-900">📍 ទីតាំង GPS បច្ចុប្បន្នរបស់អ្នក</div>
                    <div className="font-mono-num text-[11px] text-slate-600">
                      {(userLat as number).toFixed(6)}, {(userLon as number).toFixed(6)}
                    </div>
                    <div className={isInsideGeofence ? 'text-emerald-700 font-bold' : 'text-red-700 font-bold'}>
                      ចម្ងាយពីសាលា៖ {toKhmerNum(distIn ?? 0)} m
                    </div>
                  </div>
                </InfoWindow>
              )}
            </>
          )}

          {/* Recent Attendance Pins */}
          {mode === 'attendance' &&
            mapCheckinMarkers.map((rec) => (
              <CheckinPointMarker
                key={rec.id}
                record={rec}
                isSelected={openInfo === rec.id}
                onSelect={() => setOpenInfo(rec.id)}
                onClose={() => setOpenInfo(null)}
              />
            ))}
        </GoogleMap>
      </div>

      {/* Legend */}
      {mode === 'attendance' && (
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 px-1">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-700 inline-block" /> ទីតាំងសាលា & រង្វង់អនុញ្ញាត
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" /> GPS អ្នកប្រើប្រាស់ / ចុះវត្តមានចូល
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> ចុះវត្តមានចេញ
          </span>
        </div>
      )}
    </div>
  );
}

export function SchoolLocationMap(props: SchoolLocationMapProps) {
  const apiContext = useContext(APIProviderContext);

  if (!apiContext) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 space-y-1">
        <div className="font-bold text-slate-800 flex items-center gap-1.5">
          <MapPin className="w-4 h-4 text-blue-700" />
          <span>ផែនទី Google Maps — {props.schoolName}</span>
        </div>
        <div className="font-mono-num text-[11px]">
          កូអរដោនេសាលា៖ {props.schoolLat.toFixed(6)}, {props.schoolLon.toFixed(6)} • រង្វង់{' '}
          {toKhmerNum(props.maxDistMeters)} m
        </div>
        <div className="text-[11px] text-slate-500">
          កំពុងភ្ជាប់សេវាកម្ម Google Maps API... (ត្រូវការ VITE_GOOGLE_MAPS_API_KEY)
        </div>
      </div>
    );
  }

  return <SchoolLocationMapInner {...props} />;
}
