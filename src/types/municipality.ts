export type MunicipalityTypeOption = 'auto' | '市' | '町' | '村';

export type RegionFlavorOption =
  | 'auto'
  | 'coastal'
  | 'mountain'
  | 'academic'
  | 'historic'
  | 'futuristic';

export type PopulationScaleOption =
  | 'auto'
  | 'under_city_threshold'
  | 'compact'
  | 'large';

export interface EmblemPathElement {
  d: string;
  role: 'primary' | 'secondary' | 'cutout';
  fill?: boolean;
  strokeWidth?: number;
}

export interface PopulationPoint {
  year: number;
  eraLabel: string;
  population: number;
  event?: string;
}

export interface IndustryItem {
  name: string;
  sharePercent: number;
  description: string;
}

export interface SpecialtyItem {
  name: string;
  category: string;
  description: string;
}

export interface WaterBody {
  name: string;
  kind: 'sea' | 'lake' | 'river';
  pathD: string;
  labelX: number;
  labelY: number;
}

export interface MountainPeak {
  name: string;
  elevationM: number;
  x: number;
  y: number;
  radius: number;
}

export interface DistrictZone {
  name: string;
  reading: string;
  x: number;
  y: number;
  radius: number;
  kind: 'downtown' | 'residential' | 'industrial' | 'rural' | 'port' | 'resort';
  description: string;
}

export interface HouseFootprint {
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
}

export interface ResidentialArea {
  name: string;
  density: 'dense' | 'suburban' | 'rural';
  x: number;
  y: number;
  radius: number;
  housingType: string;
  description: string;
  houses: HouseFootprint[];
}

export interface ContourLine {
  elevationM: number;
  isIndex: boolean;
  pathD: string;
  labelX: number;
  labelY: number;
}

export interface NeighborMunicipality {
  name: string;
  direction: '北' | '北東' | '東' | '南東' | '南' | '南西' | '西' | '北西';
  edgeX: number;
  edgeY: number;
  connectionType: string;
  relationNote: string;
}

export interface RoadPath {
  name: string;
  kind: 'expressway' | 'national' | 'prefectural';
  pathD: string;
}

export interface RailwayStation {
  name: string;
  reading: string;
  stationNumber: string;
  x: number;
  y: number;
  isMajor: boolean;
  transfers: string[];
  dailyPassengers: number;
  description: string;
}

export interface RailwayLine {
  id: string;
  name: string;
  operator: string;
  color: string;
  lineCode: string;
  description: string;
  dailyRidership: string;
  stations: RailwayStation[];
}

export interface HistoryEvent {
  year: string;
  era: string;
  title: string;
  description: string;
}

export interface TouristSpot {
  id: string;
  name: string;
  reading: string;
  category: string;
  bestSeason: string;
  access: string;
  x: number;
  y: number;
  description: string;
  highlight: string;
}

export interface MunicipalityProfile {
  id: string;
  createdAt: string;
  identity: {
    fullName: string;
    baseName: string;
    reading: string;
    romaji: string;
    type: '市' | '町' | '村';
    prefecture: string;
    region: string;
    catchphrase: string;
    establishedDate: string;
    municipalityCode: string;
    hallAddress: string;
    mayorName: string;
  };
  emblem: {
    concept: string;
    primaryColor: string;
    secondaryColor: string;
    svgPaths: EmblemPathElement[];
  };
  demographics: {
    population: number;
    households: number;
    areaKm2: number;
    densityPerKm2: number;
    agingRatePercent: number;
    youthRatePercent: number;
    workingRatePercent: number;
    cityThreshold: number;
    meetsCityThreshold: boolean;
    peakPopulation: number;
    peakYear: number;
    legalStatusNote: string;
    populationHistory: PopulationPoint[];
    populationSummary: string;
  };
  symbols: {
    tree: string;
    flower: string;
    bird: string;
    mascot: {
      name: string;
      description: string;
    };
  };
  characteristics: {
    overview: string;
    geographyClimate: string;
    climateMetrics: {
      avgTempC: number;
      annualRainfallMm: number;
      climateType: string;
    };
    industries: IndustryItem[];
    specialties: SpecialtyItem[];
  };
  mapData: {
    terrainType: 'coastal' | 'mountain' | 'basin' | 'river_plain' | 'island' | 'plateau';
    compassNote: string;
    boundaryPathD: string;
    waterBodies: WaterBody[];
    mountains: MountainPeak[];
    contourLines: ContourLine[];
    districts: DistrictZone[];
    residentialAreas: ResidentialArea[];
    roads: RoadPath[];
    neighbors: NeighborMunicipality[];
  };
  railways: {
    overview: string;
    lines: RailwayLine[];
  };
  history: {
    etymology: string;
    timeline: HistoryEvent[];
  };
  tourism: {
    overview: string;
    spots: TouristSpot[];
  };
}

export type MapFocusItem =
  | { kind: 'station'; lineName: string; lineColor: string; station: RailwayStation }
  | { kind: 'spot'; spot: TouristSpot }
  | { kind: 'district'; district: DistrictZone }
  | { kind: 'mountain'; mountain: MountainPeak }
  | { kind: 'residential'; area: ResidentialArea }
  | { kind: 'neighbor'; neighbor: NeighborMunicipality };
