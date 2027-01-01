import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Bike,
  Bus,
  Car,
  ChevronDown,
  ChevronUp,
  Compass,
  Crosshair,
  ExternalLink,
  Footprints,
  Loader2,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  Route as RouteIcon,
  Search,
  Send,
  Star,
  X,
} from 'lucide-react';
import type { Conversation, LocationData } from '../../types';
import {
  type ComputedRouteSummary,
  type DiscoveredPlaceItem,
  type RouteStepSummary,
  PLACE_FETCH_FIELDS,
  formatDistanceLabel,
  formatDurationLabel,
  isGmpQuotaError,
  toDiscoveredPlaceItem,
  useAutocompleteSuggestions,
  usePlaceDiscovery,
} from './useGoogleMapsServices';

const MAPS_API_KEY = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
const DEFAULT_CENTER: google.maps.LatLngLiteral = { lat: 23.8103, lng: 90.4125 }; // Dhaka
const GMP_ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];

const NEARBY_CATEGORIES: Array<{
  id: string;
  label: string;
  types: string[];
  color: string;
}> = [
  { id: 'restaurant', label: 'Restaurants', types: ['restaurant'], color: '#F97316' },
  { id: 'cafe', label: 'Cafes', types: ['cafe', 'coffee_shop'], color: '#A855F7' },
  { id: 'hospital', label: 'Hospitals', types: ['hospital', 'pharmacy'], color: '#EF4444' },
  { id: 'atm', label: 'ATM / Bank', types: ['atm', 'bank'], color: '#0EA5E9' },
  { id: 'shopping', label: 'Shopping', types: ['shopping_mall', 'supermarket'], color: '#EC4899' },
  { id: 'park', label: 'Parks', types: ['park'], color: '#22C55E' },
  { id: 'gas', label: 'Fuel', types: ['gas_station'], color: '#EAB308' },
  { id: 'transit', label: 'Transit', types: ['transit_station', 'bus_station', 'train_station'], color: '#14B8A6' },
];

type RouteEndpoint = string | google.maps.LatLngLiteral;

interface RouteOverlayControllerProps {
  origin: RouteEndpoint | null;
  destination: RouteEndpoint | null;
  travelMode: google.maps.TravelModeString;
  triggerSeq: number;
  onSummaryChange: (summary: ComputedRouteSummary | null) => void;
  onLoadingChange: (loading: boolean) => void;
  onErrorChange: (err: string | null) => void;
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

function serializeEndpoint(val: RouteEndpoint | null): string {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  return `${val.lat.toFixed(6)},${val.lng.toFixed(6)}`;
}

const RouteOverlayController: React.FC<RouteOverlayControllerProps> = ({
  origin,
  destination,
  travelMode,
  triggerSeq,
  onSummaryChange,
  onLoadingChange,
  onErrorChange,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);

  const originRef = useRef(origin);
  const destinationRef = useRef(destination);
  const onSummaryRef = useRef(onSummaryChange);
  const onLoadingRef = useRef(onLoadingChange);
  const onErrorRef = useRef(onErrorChange);

  useEffect(() => {
    originRef.current = origin;
    destinationRef.current = destination;
    onSummaryRef.current = onSummaryChange;
    onLoadingRef.current = onLoadingChange;
    onErrorRef.current = onErrorChange;
  });

  const originKey = serializeEndpoint(origin);
  const destinationKey = serializeEndpoint(destination);

  useEffect(() => {
    if (!originKey || !destinationKey) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      inFlightRef.current = null;
      onSummaryRef.current(null);
      onErrorRef.current(null);
      onLoadingRef.current(false);
      return;
    }

    if (!routesLib || !map) return;

    const requestKey = `${originKey}->${destinationKey}:${travelMode}:${triggerSeq}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      onLoadingRef.current(false);
      return;
    }

    let cancelled = false;
    let activePromise: ComputeRoutesPromise;

    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: originRef.current as RouteEndpoint,
        destination: destinationRef.current as RouteEndpoint,
        travelMode,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
        internalUsageAttributionIds: GMP_ATTRIBUTION_IDS,
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onErrorRef.current(null);
    onLoadingRef.current(true);

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        onLoadingRef.current(false);

        if (!routes || routes.length === 0) {
          onSummaryRef.current(null);
          onErrorRef.current('No route found between those locations for this travel mode.');
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#25D366',
            strokeOpacity: 0.92,
            strokeWeight: 6,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport);
        }

        const firstLeg = primaryRoute.legs?.[0];
        const steps: RouteStepSummary[] = (firstLeg?.steps || [])
          .slice(0, 25)
          .map((st, idx) => ({
            index: idx + 1,
            instructions: st.instructions?.trim() || 'Continue on route',
            maneuver: st.maneuver || null,
            distanceText: st.localizedValues?.distance || formatDistanceLabel(st.distanceMeters || 0),
            durationText:
              st.localizedValues?.staticDuration || formatDurationLabel(st.staticDurationMillis || 0),
          }));

        const distanceMeters = primaryRoute.distanceMeters ?? 0;
        const durationMillis = primaryRoute.durationMillis ?? 0;

        onSummaryRef.current({
          distanceMeters,
          durationMillis,
          distanceLabel:
            primaryRoute.localizedValues?.distance || formatDistanceLabel(distanceMeters),
          durationLabel:
            primaryRoute.localizedValues?.duration || formatDurationLabel(durationMillis),
          travelMode,
          steps,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        // Keep lastFetchedKeyRef latched so failed requests never auto-retry in a loop
        lastFetchedKeyRef.current = requestKey;
        onLoadingRef.current(false);
        onSummaryRef.current(null);
        if (isGmpQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        console.error('Error computing routes:', err);
        onErrorRef.current(
          err instanceof Error
            ? err.message
            : 'Unable to calculate directions. Check locations or try another travel mode.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destinationKey, travelMode, triggerSeq]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
};

interface PlaceMarkerWithInfoProps {
  place: DiscoveredPlaceItem;
  selected: boolean;
  onSelect: (place: DiscoveredPlaceItem) => void;
  onCloseInfo: () => void;
  onGetDirections: (place: DiscoveredPlaceItem) => void;
  onSharePlace?: (place: DiscoveredPlaceItem) => void;
}

const PlaceMarkerWithInfo: React.FC<PlaceMarkerWithInfoProps> = ({
  place,
  selected,
  onSelect,
  onCloseInfo,
  onGetDirections,
  onSharePlace,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={place.location}
        title={place.name}
        onClick={() => onSelect(place)}
      >
        <Pin
          background={selected ? '#25D366' : '#0EA5E9'}
          borderColor={selected ? '#064E3B' : '#0369A1'}
          glyphColor={selected ? '#0B141A' : '#FFFFFF'}
          scale={selected ? 1.25 : 1}
        />
      </AdvancedMarker>
      {selected && marker && (
        <InfoWindow anchor={marker} maxWidth={270} onCloseClick={onCloseInfo}>
          <div className="text-slate-900 space-y-2 p-0.5 min-w-[210px]">
            <div>
              <p className="font-bold text-[13px] leading-snug text-slate-900">{place.name}</p>
              <p className="text-[11px] text-emerald-700 font-semibold">{place.category}</p>
              <p className="text-[11px] text-slate-600 leading-snug mt-0.5">{place.address}</p>
            </div>
            {typeof place.rating === 'number' && (
              <div className="flex items-center gap-1 text-[11px] font-semibold text-amber-600">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                <span>{place.rating.toFixed(1)}</span>
                {place.userRatingCount ? (
                  <span className="text-slate-500 font-normal">
                    ({place.userRatingCount.toLocaleString()})
                  </span>
                ) : null}
              </div>
            )}
            {place.phoneNumber && (
              <p className="text-[11px] text-slate-600 flex items-center gap-1">
                <Phone className="w-3 h-3 text-slate-500" />
                <span>{place.phoneNumber}</span>
              </p>
            )}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => onGetDirections(place)}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1"
              >
                <Navigation className="w-3 h-3" />
                <span>Directions</span>
              </button>
              {onSharePlace && (
                <button
                  type="button"
                  onClick={() => onSharePlace(place)}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                >
                  <Send className="w-3 h-3" />
                  <span>Send</span>
                </button>
              )}
              {place.googleMapsUri && (
                <a
                  href={place.googleMapsUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium inline-flex items-center gap-1"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Maps</span>
                </a>
              )}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

interface NexusGoogleMapsExplorerInnerProps {
  conversations?: Conversation[];
  onShareLocationToChat?: (location: LocationData, conversationId: string) => Promise<void>;
  onSelectLocationForPicker?: (location: LocationData) => void;
  initialFocusLocation?: LocationData | null;
  compactMode?: boolean;
}

const NexusGoogleMapsExplorerInner: React.FC<NexusGoogleMapsExplorerInnerProps> = ({
  conversations = [],
  onShareLocationToChat,
  onSelectLocationForPicker,
  initialFocusLocation = null,
  compactMode = false,
}) => {
  const apiStatus = useApiLoadingStatus();
  const map = useMap();

  const initialPoint: google.maps.LatLngLiteral = initialFocusLocation
    ? { lat: initialFocusLocation.lat, lng: initialFocusLocation.lng }
    : DEFAULT_CENTER;

  const [mapCenter, setMapCenter] = useState<google.maps.LatLngLiteral>(initialPoint);
  const [userGpsPos, setUserGpsPos] = useState<google.maps.LatLngLiteral | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [selectedPlace, setSelectedPlace] = useState<DiscoveredPlaceItem | null>(() =>
    initialFocusLocation
      ? {
          id: `pin_${initialFocusLocation.lat.toFixed(5)}_${initialFocusLocation.lng.toFixed(5)}`,
          name: initialFocusLocation.label || 'Shared Location',
          address: `${initialFocusLocation.lat.toFixed(5)}, ${initialFocusLocation.lng.toFixed(5)}`,
          location: { lat: initialFocusLocation.lat, lng: initialFocusLocation.lng },
          category: 'Shared Pin',
        }
      : null
  );

  // Route planner state
  const [routeOpen, setRouteOpen] = useState(Boolean(initialFocusLocation));
  const [originText, setOriginText] = useState('My Current Location');
  const [destText, setDestText] = useState(initialFocusLocation?.label || '');
  const [originEndpoint, setOriginEndpoint] = useState<RouteEndpoint | null>(null);
  const [destEndpoint, setDestEndpoint] = useState<RouteEndpoint | null>(
    initialFocusLocation ? { lat: initialFocusLocation.lat, lng: initialFocusLocation.lng } : null
  );
  const [travelMode, setTravelMode] = useState<google.maps.TravelModeString>('DRIVING');
  const [routeTriggerSeq, setRouteTriggerSeq] = useState(0);
  const [routeSummary, setRouteSummary] = useState<ComputedRouteSummary | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [stepsExpanded, setStepsExpanded] = useState(false);

  // Share-to-chat modal state
  const [sharePlace, setSharePlace] = useState<DiscoveredPlaceItem | null>(null);
  const [sendingChatId, setSendingChatId] = useState<string | null>(null);
  const [shareSuccessMsg, setShareSuccessMsg] = useState<string | null>(null);

  const autocompleteBias = useMemo(
    () => ({ center: userGpsPos || mapCenter, radius: 25000 }),
    [userGpsPos, mapCenter]
  );

  const {
    placesLib,
    suggestions,
    isLoading: suggestionsLoading,
    error: autocompleteError,
    retry: retryAutocomplete,
    resetSession,
  } = useAutocompleteSuggestions(searchInput, {
    locationBias: autocompleteBias,
  });

  const {
    places,
    setPlaces,
    loading: placesLoading,
    error: placesError,
    searchByText,
    searchNearby,
    clearResults,
  } = usePlaceDiscovery();

  const requestUserLocation = useCallback(
    (panToMap = true): Promise<google.maps.LatLngLiteral | null> => {
      return new Promise((resolve) => {
        if (typeof navigator === 'undefined' || !navigator.geolocation) {
          setGpsStatus('Geolocation is not supported on this device.');
          resolve(null);
          return;
        }
        setGpsStatus('Detecting GPS location...');
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const pt = { lat: pos.coords.latitude, lng: pos.coords.longitude };
            setUserGpsPos(pt);
            setGpsStatus(null);
            if (panToMap && map) {
              map.panTo(pt);
              map.setZoom(14);
              setMapCenter(pt);
            }
            resolve(pt);
          },
          () => {
            setGpsStatus('Location access denied — using map center instead.');
            resolve(null);
          },
          { enableHighAccuracy: true, timeout: 9000, maximumAge: 60000 }
        );
      });
    },
    [map]
  );

  const handleSelectSuggestion = async (suggestion: google.maps.places.AutocompleteSuggestion) => {
    if (!placesLib || !suggestion.placePrediction) return;
    const placeObj = suggestion.placePrediction.toPlace();
    try {
      await placeObj.fetchFields({ fields: PLACE_FETCH_FIELDS });
      const item = toDiscoveredPlaceItem(placeObj);
      resetSession();
      setShowSuggestions(false);
      if (item) {
        setSearchInput(item.name);
        setActiveCategory(null);
        setPlaces([item]);
        setSelectedPlace(item);
        setMapCenter(item.location);
        if (map) {
          if (placeObj.viewport) {
            map.fitBounds(placeObj.viewport);
          } else {
            map.panTo(item.location);
            map.setZoom(15);
          }
        }
      }
    } catch (err) {
      if (isGmpQuotaError(err)) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      console.error('Place fetchFields halted:', err);
    }
  };

  const handleTextSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) return;
    setShowSuggestions(false);
    setActiveCategory(null);
    const found = await searchByText(q, userGpsPos || mapCenter, true);
    if (found && found.length > 0) {
      setSelectedPlace(found[0]);
      setMapCenter(found[0].location);
      if (map) {
        const bounds = new google.maps.LatLngBounds();
        found.forEach((p) => bounds.extend(p.location));
        if (found.length > 1) {
          map.fitBounds(bounds, 56);
        } else {
          map.panTo(found[0].location);
          map.setZoom(15);
        }
      }
    }
  };

  const handleCategoryClick = async (cat: (typeof NEARBY_CATEGORIES)[number]) => {
    if (activeCategory === cat.id) {
      setActiveCategory(null);
      clearResults();
      setSelectedPlace(null);
      return;
    }
    setActiveCategory(cat.id);
    setShowSuggestions(false);
    const anchor = userGpsPos || mapCenter;
    const found = await searchNearby(cat.types, anchor, 5000, true);
    if (found && found.length > 0) {
      setSelectedPlace(found[0]);
      if (map) {
        const bounds = new google.maps.LatLngBounds();
        found.forEach((p) => bounds.extend(p.location));
        map.fitBounds(bounds, 56);
      }
    }
  };

  const handleGetDirectionsToPlace = async (place: DiscoveredPlaceItem) => {
    setRouteOpen(true);
    setDestText(place.name);
    setDestEndpoint(place.location);
    if (originText === 'My Current Location' || !originText.trim()) {
      const gps = userGpsPos || (await requestUserLocation(false));
      if (gps) {
        setOriginText('My Current Location');
        setOriginEndpoint(gps);
      } else {
        setOriginText('Current Map Center');
        setOriginEndpoint(mapCenter);
      }
    } else {
      setOriginEndpoint(originText.trim());
    }
    setRouteTriggerSeq((n) => n + 1);
  };

  const handleComputeCustomRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedDest = destText.trim();
    if (!trimmedDest) return;
    let resolvedOrigin: RouteEndpoint;
    if (originText.trim() === 'My Current Location') {
      const gps = userGpsPos || (await requestUserLocation(false));
      resolvedOrigin = gps || mapCenter;
    } else {
      resolvedOrigin = originText.trim() || userGpsPos || mapCenter;
    }
    const resolvedDest: RouteEndpoint =
      selectedPlace && trimmedDest === selectedPlace.name
        ? selectedPlace.location
        : trimmedDest;
    setOriginEndpoint(resolvedOrigin);
    setDestEndpoint(resolvedDest);
    setRouteTriggerSeq((n) => n + 1);
  };

  const handleShareConfirm = async (conversationId: string) => {
    if (!sharePlace || !onShareLocationToChat || sendingChatId) return;
    setSendingChatId(conversationId);
    try {
      await onShareLocationToChat(
        {
          lat: sharePlace.location.lat,
          lng: sharePlace.location.lng,
          label: `${sharePlace.name} — ${sharePlace.address}`,
        },
        conversationId
      );
      setShareSuccessMsg(`Sent "${sharePlace.name}" to chat!`);
      setSharePlace(null);
      window.setTimeout(() => setShareSuccessMsg(null), 2600);
    } finally {
      setSendingChatId(null);
    }
  };

  if (apiStatus === APILoadingStatus.AUTH_FAILURE || apiStatus === APILoadingStatus.FAILED) {
    return (
      <div className="rounded-2xl bg-[#111B21] border border-amber-500/35 p-6 text-center space-y-2.5">
        <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
        <h3 className="text-sm font-bold text-[#E9EDEF]">Google Maps could not load</h3>
        <p className="text-xs text-[#8696A0] max-w-md mx-auto">
          Please verify your network connection or API key restrictions/quota in Google Cloud Console.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {shareSuccessMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs font-semibold text-emerald-300 flex items-center justify-between">
          <span>{shareSuccessMsg}</span>
          <button type="button" onClick={() => setShareSuccessMsg(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search & Controls Bar */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-3 sm:p-4 space-y-3">
        <form onSubmit={handleTextSearchSubmit} className="relative flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onFocus={() => setShowSuggestions(true)}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setShowSuggestions(true);
              }}
              placeholder="Search real-world places, landmarks, restaurants..."
              aria-label="Search real-world places"
              className="w-full h-10 pl-9 pr-8 rounded-xl bg-[#0B141A] border border-[#2A3942] focus:border-[#25D366] text-xs sm:text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  resetSession();
                  setShowSuggestions(false);
                }}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#8696A0] hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Places (New) Autocomplete Dropdown */}
            {showSuggestions && (suggestions.length > 0 || suggestionsLoading || autocompleteError) && (
              <div className="absolute left-0 right-0 top-11 z-30 rounded-xl bg-[#182229] border border-[#2A3942] shadow-2xl overflow-hidden max-h-64 overflow-y-auto">
                {suggestionsLoading && (
                  <div className="px-3.5 py-2.5 text-xs text-[#8696A0] flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#25D366]" />
                    <span>Searching Places...</span>
                  </div>
                )}
                {autocompleteError && (
                  <div className="px-3.5 py-2.5 text-xs text-rose-300 flex items-center justify-between gap-2">
                    <span className="truncate">{autocompleteError}</span>
                    <button
                      type="button"
                      onClick={retryAutocomplete}
                      className="px-2 py-1 rounded bg-rose-500/20 text-rose-200 font-semibold shrink-0"
                    >
                      Retry
                    </button>
                  </div>
                )}
                {suggestions.map((sug, idx) => {
                  const pred = sug.placePrediction;
                  if (!pred) return null;
                  return (
                    <button
                      key={pred.placeId || `${idx}_${pred.text.text}`}
                      type="button"
                      onClick={() => void handleSelectSuggestion(sug)}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-[#202C33] border-b last:border-b-0 border-[#222E35] flex items-start gap-2.5 transition-colors"
                    >
                      <MapPin className="w-4 h-4 text-[#25D366] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#E9EDEF] truncate">
                          {pred.mainText?.text || pred.text.text}
                        </p>
                        {pred.secondaryText?.text && (
                          <p className="text-[11px] text-[#8696A0] truncate">
                            {pred.secondaryText.text}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={placesLoading || !searchInput.trim()}
            className="h-10 px-3.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-xs font-bold shrink-0 inline-flex items-center gap-1.5"
          >
            {placesLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">Search</span>
          </button>

          <button
            type="button"
            onClick={() => void requestUserLocation(true)}
            title="Use My Current Location"
            aria-label="Center map on my GPS location"
            className="h-10 w-10 rounded-xl bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-[#25D366] flex items-center justify-center shrink-0"
          >
            <Crosshair className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setRouteOpen((v) => !v)}
            title="Directions & Routes"
            className={`h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors ${
              routeOpen
                ? 'bg-[#25D366]/15 border-[#25D366]/50 text-[#25D366]'
                : 'bg-[#182229] hover:bg-[#202C33] border-[#2A3942] text-[#E9EDEF]'
            }`}
          >
            <RouteIcon className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Routes</span>
          </button>
        </form>

        {/* Nearby Category Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {NEARBY_CATEGORIES.map((cat) => {
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => void handleCategoryClick(cat)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap border transition-colors ${
                  active
                    ? 'bg-[#25D366] border-[#25D366] text-[#0B141A]'
                    : 'bg-[#0B141A] border-[#22303A] text-[#AEBAC1] hover:text-white hover:border-[#25D366]/45'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {gpsStatus && (
          <p className="text-[11px] text-[#8696A0]">{gpsStatus}</p>
        )}
        {placesError && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3 py-2 text-xs text-rose-200 flex items-center justify-between gap-2">
            <span>{placesError}</span>
          </div>
        )}
      </div>

      {/* Directions & Route Planner Panel */}
      {routeOpen && (
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-3.5 sm:p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Navigation className="w-4 h-4 text-[#25D366]" />
              <h3 className="text-xs sm:text-sm font-bold text-[#E9EDEF]">
                Google Maps Directions &amp; Routes
              </h3>
            </div>
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'DRIVING', label: 'Drive', Icon: Car },
                  { id: 'WALKING', label: 'Walk', Icon: Footprints },
                  { id: 'BICYCLING', label: 'Bike', Icon: Bike },
                  { id: 'TRANSIT', label: 'Transit', Icon: Bus },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTravelMode(id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                    travelMode === id
                      ? 'bg-[#25D366] text-[#0B141A]'
                      : 'bg-[#182229] text-[#AEBAC1] hover:text-white'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span className="hidden xs:inline">{label}</span>
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleComputeCustomRoute} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
            <input
              type="text"
              value={originText}
              onChange={(e) => setOriginText(e.target.value)}
              placeholder="Origin (or My Current Location)"
              aria-label="Route origin"
              className="h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] focus:border-[#25D366] text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none"
            />
            <input
              type="text"
              value={destText}
              onChange={(e) => setDestText(e.target.value)}
              placeholder="Destination address or place name"
              aria-label="Route destination"
              className="h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] focus:border-[#25D366] text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none"
            />
            <button
              type="submit"
              disabled={routeLoading || !destText.trim()}
              className="h-9 px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-xs font-bold inline-flex items-center justify-center gap-1.5"
            >
              {routeLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RouteIcon className="w-3.5 h-3.5" />
              )}
              <span>Go</span>
            </button>
          </form>

          {routeError && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3 py-2 text-xs text-amber-200 flex items-center justify-between gap-2">
              <span>{routeError}</span>
              <button
                type="button"
                onClick={() => setRouteTriggerSeq((n) => n + 1)}
                className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-100 font-semibold inline-flex items-center gap-1 shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            </div>
          )}

          {routeSummary && (
            <div className="rounded-xl bg-[#0B141A] border border-[#25D366]/35 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-[#8696A0] font-semibold">
                      Distance
                    </p>
                    <p className="text-sm font-bold text-[#E9EDEF] tabular-nums">
                      {routeSummary.distanceLabel}
                    </p>
                  </div>
                  <div className="h-6 w-px bg-[#222E35]" />
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-[#8696A0] font-semibold">
                      Est. Time ({routeSummary.travelMode})
                    </p>
                    <p className="text-sm font-bold text-[#25D366] tabular-nums">
                      {routeSummary.durationLabel}
                    </p>
                  </div>
                </div>
                {routeSummary.steps.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStepsExpanded((v) => !v)}
                    className="px-2.5 py-1 rounded-lg bg-[#182229] hover:bg-[#202C33] text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-1"
                  >
                    <span>Steps ({routeSummary.steps.length})</span>
                    {stepsExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                )}
              </div>

              {stepsExpanded && routeSummary.steps.length > 0 && (
                <ol className="space-y-1.5 pt-2 border-t border-[#1F2C34] max-h-48 overflow-y-auto custom-scrollbar">
                  {routeSummary.steps.map((st) => (
                    <li
                      key={st.index}
                      className="text-xs text-[#D1D7DB] flex items-start justify-between gap-2 py-1 border-b last:border-b-0 border-[#182229]"
                    >
                      <span className="min-w-0">
                        <span className="text-[#25D366] font-mono mr-1.5">{st.index}.</span>
                        {st.instructions}
                      </span>
                      <span className="text-[10.5px] text-[#8696A0] font-mono whitespace-nowrap shrink-0">
                        {st.distanceText} · {st.durationText}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      )}

      {/* Interactive Google Map Canvas (explicit non-zero CSS height + mapId + mandatory attribution) */}
      <div
        className={`relative w-full rounded-2xl overflow-hidden border border-[#222E35] bg-[#0B141A] ${
          compactMode ? 'h-[320px] sm:h-[380px]' : 'h-[380px] sm:h-[440px] lg:h-[500px]'
        }`}
      >
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={initialPoint}
          defaultZoom={initialFocusLocation ? 15 : 13}
          gestureHandling="greedy"
          streetViewControl
          mapTypeControl
          fullscreenControl
          internalUsageAttributionIds={GMP_ATTRIBUTION_IDS}
          onCameraChanged={(ev) => {
            if (ev.detail?.center) {
              setMapCenter(ev.detail.center);
            }
          }}
          style={{ width: '100%', height: '100%' }}
        >
          <RouteOverlayController
            origin={originEndpoint}
            destination={destEndpoint}
            travelMode={travelMode}
            triggerSeq={routeTriggerSeq}
            onSummaryChange={setRouteSummary}
            onLoadingChange={setRouteLoading}
            onErrorChange={setRouteError}
          />

          {userGpsPos && (
            <AdvancedMarker position={userGpsPos} title="My Current Location">
              <div className="w-4 h-4 rounded-full bg-sky-400 border-2 border-white shadow-lg ring-4 ring-sky-400/35" />
            </AdvancedMarker>
          )}

          {places.map((p) => (
            <PlaceMarkerWithInfo
              key={p.id}
              place={p}
              selected={selectedPlace?.id === p.id}
              onSelect={(clicked) => setSelectedPlace(clicked)}
              onCloseInfo={() => setSelectedPlace(null)}
              onGetDirections={(target) => void handleGetDirectionsToPlace(target)}
              onSharePlace={
                onSelectLocationForPicker
                  ? (target) =>
                      onSelectLocationForPicker({
                        lat: target.location.lat,
                        lng: target.location.lng,
                        label: `${target.name} — ${target.address}`,
                      })
                  : conversations.length > 0 && onShareLocationToChat
                    ? (target) => setSharePlace(target)
                    : undefined
              }
            />
          ))}
        </GoogleMap>
      </div>

      {/* Places Results Cards */}
      {places.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h4 className="text-xs font-bold text-[#8696A0] uppercase tracking-wider">
              Discovered Places ({places.length})
            </h4>
            <button
              type="button"
              onClick={() => {
                clearResults();
                setActiveCategory(null);
                setSelectedPlace(null);
              }}
              className="text-xs font-semibold text-[#8696A0] hover:text-white"
            >
              Clear pins
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {places.map((item) => {
              const isSelected = selectedPlace?.id === item.id;
              return (
                <div
                  key={item.id}
                  onClick={() => {
                    setSelectedPlace(item);
                    setMapCenter(item.location);
                    map?.panTo(item.location);
                    map?.setZoom(15);
                  }}
                  className={`cursor-pointer rounded-2xl p-3.5 border transition-colors space-y-2 ${
                    isSelected
                      ? 'bg-[#18252E] border-[#25D366]'
                      : 'bg-[#111B21] border-[#222E35] hover:border-[#25D366]/45'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#E9EDEF] truncate">{item.name}</p>
                      <p className="text-[11px] font-medium text-[#25D366] truncate">
                        {item.category}
                      </p>
                      <p className="text-xs text-[#8696A0] line-clamp-2 mt-0.5">{item.address}</p>
                    </div>
                    {typeof item.rating === 'number' && (
                      <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-300 text-xs font-bold inline-flex items-center gap-1 shrink-0">
                        <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                        {item.rating.toFixed(1)}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleGetDirectionsToPlace(item);
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-[#25D366]/15 hover:bg-[#25D366] text-[#25D366] hover:text-[#0B141A] text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      <span>Directions</span>
                    </button>

                    {onSelectLocationForPicker && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectLocationForPicker({
                            lat: item.location.lat,
                            lng: item.location.lng,
                            label: `${item.name} — ${item.address}`,
                          });
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Send This Place</span>
                      </button>
                    )}

                    {!onSelectLocationForPicker &&
                      conversations.length > 0 &&
                      onShareLocationToChat && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSharePlace(item);
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-[#182229] hover:bg-[#202C33] text-[#E9EDEF] text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Send className="w-3.5 h-3.5 text-[#25D366]" />
                          <span>Share to Chat</span>
                        </button>
                      )}

                    {item.googleMapsUri && (
                      <a
                        href={item.googleMapsUri}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="px-2.5 py-1.5 rounded-xl bg-[#182229] hover:bg-[#202C33] text-[#AEBAC1] text-xs font-medium inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Maps</span>
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Share Place to Chat Picker Modal */}
      {sharePlace && onShareLocationToChat && (
        <div
          onClick={() => !sendingChatId && setSharePlace(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#111B21] border border-[#2A3942] p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#E9EDEF] truncate">
                  Share &ldquo;{sharePlace.name}&rdquo;
                </h3>
                <p className="text-xs text-[#8696A0] truncate">{sharePlace.address}</p>
              </div>
              <button
                type="button"
                onClick={() => setSharePlace(null)}
                className="p-1.5 rounded-full text-[#8696A0] hover:bg-[#202C33]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-64 overflow-y-auto custom-scrollbar space-y-1.5">
              {conversations.map((conv) => (
                <button
                  key={conv.id}
                  type="button"
                  disabled={Boolean(sendingChatId)}
                  onClick={() => void handleShareConfirm(conv.id)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#0B141A] hover:bg-[#182229] border border-[#222E35] flex items-center justify-between gap-2 text-left transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#E9EDEF] truncate">{conv.name}</p>
                    <p className="text-[10.5px] text-[#8696A0] truncate">
                      {conv.isGroup ? 'Group chat' : 'Direct chat'}
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-[#25D366] text-[#0B141A] text-[11px] font-bold shrink-0">
                    {sendingChatId === conv.id ? 'Sending...' : 'Send Pin'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface NexusGoogleMapsExplorerProps {
  conversations?: Conversation[];
  onShareLocationToChat?: (location: LocationData, conversationId: string) => Promise<void>;
  onSelectLocationForPicker?: (location: LocationData) => void;
  initialFocusLocation?: LocationData | null;
  compactMode?: boolean;
}

export const NexusGoogleMapsExplorer: React.FC<NexusGoogleMapsExplorerProps> = (props) => {
  if (!MAPS_API_KEY) {
    return (
      <div className="rounded-2xl bg-[#111B21] border border-amber-500/35 p-6 text-center space-y-2.5">
        <Compass className="w-8 h-8 text-amber-400 mx-auto" />
        <h3 className="text-sm font-bold text-[#E9EDEF]">Google Maps API Key Required</h3>
        <p className="text-xs text-[#8696A0] max-w-md mx-auto leading-relaxed">
          Google Maps features require a configured <code className="text-[#25D366]">VITE_GOOGLE_MAPS_API_KEY</code>{' '}
          environment secret. Restart the app or add your key in environment settings to explore maps, places, and directions.
        </p>
      </div>
    );
  }

  return (
    <APIProvider
      apiKey={MAPS_API_KEY}
      libraries={['places', 'routes', 'marker']}
      language="en"
      region="US"
    >
      <NexusGoogleMapsExplorerInner {...props} />
    </APIProvider>
  );
};

interface GoogleMapsLocationModalProps {
  open: boolean;
  location: LocationData | null;
  onClose: () => void;
}

export const GoogleMapsLocationModal: React.FC<GoogleMapsLocationModalProps> = ({
  open,
  location,
  onClose,
}) => {
  if (!open || !location) return null;
  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[92dvh] overflow-y-auto custom-scrollbar rounded-3xl bg-[#0B141A] border border-[#2A3942] p-4 sm:p-5 space-y-3 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
              <MapPin className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-[#E9EDEF] truncate">
                {location.label || 'Shared Location'}
              </h3>
              <p className="text-[11px] font-mono text-[#8696A0]">
                {location.lat.toFixed(5)}, {location.lng.toFixed(5)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close map viewer"
            className="p-2 rounded-full bg-[#182229] hover:bg-[#202C33] text-[#8696A0] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <NexusGoogleMapsExplorer initialFocusLocation={location} compactMode />
      </div>
    </div>
  );
};
