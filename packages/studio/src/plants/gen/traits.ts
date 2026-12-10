// Visual traits derived from a PlantDef: which leaf/flower/bark textures to use, fruit, habit hints.
// Derived from genus (botanical name prefix) with category/form fallbacks, so custom or edited
// PlantDefs still get sensible visuals.
import type { PlantDef, Season } from '../types';

export type LeafKind =
  | 'broadleaf'
  | 'lobed'
  | 'narrow'
  | 'round'
  | 'compound'
  | 'smallleaf'
  | 'needle'
  | 'conifer'
  | 'scale'
  | 'grass'
  | 'palm-feather'
  | 'palm-fan'
  | 'fern'
  | 'bigleaf'
  | 'banana'
  | 'succulent';

export type FlowerKind = 'blossom' | 'daisy' | 'cluster' | 'spike' | 'ball' | 'trumpet' | 'plume';
export type BarkKind = 'rough' | 'smooth' | 'birch' | 'mottled' | 'palm-ring' | 'palm-boot' | 'fibrous';
export type ShellKind = 'leaf' | 'needle';
export type GrassHabit = 'upright' | 'arching' | 'tuft' | 'strap';

export interface PalmTraits {
  /** Trunk radius (m) at mid height. */
  trunkR: number;
  fronds: number;
  /** 0 = stiff, 1 = very droopy fronds. */
  droop: number;
  /** Number of trunks (1 = single). Negative = random 1..|n|. */
  trunks: number;
  skirt?: boolean;
  crownshaft?: string;
  curve?: number;
  /** Swollen trunk middle (royal palm). */
  swollen?: boolean;
  frondCell?: number;
}

export interface Traits {
  leaf: LeafKind;
  leafCells?: number[];
  /** Multiplier on leaf card size (relative leaf size). */
  leafScale: number;
  flower: FlowerKind;
  flowerCells?: number[];
  /** Flower head size multiplier (1 = default for the form). */
  flowerScale: number;
  /** Multiplier on flower counts. */
  flowerDensity: number;
  bark: BarkKind;
  shell: ShellKind;
  fruit?: string;
  fruitSize: number;
  fruitSeasons: Season[];
  spine?: string;
  /** Deciduous oaks/beech keep some dead leaves in winter. */
  marcescent: boolean;
  /** Mixed flower colors (seed mixes). */
  colorMix: boolean;
  /** Flower racemes hang down (wisteria). */
  hanging: boolean;
  grass: GrassHabit;
  palm?: PalmTraits;
  /** Thin, strappy leaves for spiky/yucca forms. */
  leafStyle?: 'agave' | 'aloe' | 'strap' | 'sword' | 'cane' | 'vase';
}

type T = Partial<Traits>;

// Ordered by specificity at lookup time (longest matching prefix wins, shorter prefixes apply first).
const GENUS: [string, T][] = [
  // --- trees
  ['Acer', { leaf: 'lobed', leafCells: [0, 1] }],
  ['Acer palmatum', { leaf: 'lobed', leafCells: [0, 1], leafScale: 0.8, bark: 'smooth' }],
  ['Acer griseum', { leaf: 'compound', bark: 'mottled' }],
  ['Quercus', { leaf: 'lobed', leafCells: [2, 3], marcescent: true }],
  ['Quercus virginiana', { leaf: 'broadleaf', leafScale: 0.75, marcescent: false }],
  ['Quercus agrifolia', { leaf: 'broadleaf', leafScale: 0.75, marcescent: false }],
  ['Quercus ilex', { leaf: 'broadleaf', leafScale: 0.75, marcescent: false }],
  ['Quercus phellos', { leaf: 'narrow', leafScale: 0.8 }],
  ['Betula', { leaf: 'round', leafScale: 0.8, bark: 'birch' }],
  ['Ulmus', { leaf: 'broadleaf', leafScale: 0.8 }],
  ['Ulmus parvifolia', { leaf: 'smallleaf', bark: 'mottled' }],
  ['Zelkova', { leaf: 'broadleaf', leafScale: 0.8 }],
  ['Ginkgo', { leaf: 'round' }],
  ['Gleditsia', { leaf: 'compound' }],
  ['Platanus', { leaf: 'lobed', leafCells: [0, 1], leafScale: 1.2, bark: 'mottled' }],
  ['Liriodendron', { leaf: 'round', leafScale: 1.1 }],
  ['Liquidambar', { leaf: 'lobed', leafCells: [0, 1] }],
  ['Tilia', { leaf: 'round' }],
  ['Pistacia', { leaf: 'compound' }],
  ['Salix', { leaf: 'narrow' }],
  ['Prosopis', { leaf: 'compound', leafScale: 0.8 }],
  ['Tipuana', { leaf: 'compound' }],
  ['Bursera', { leaf: 'compound', bark: 'smooth' }],
  ['Cercidiphyllum', { leaf: 'round', leafScale: 0.8 }],
  ['Carpinus', { leaf: 'broadleaf', bark: 'smooth' }],
  ['Fagus', { leaf: 'broadleaf', bark: 'smooth', marcescent: true }],
  ['Cornus', { leaf: 'broadleaf', flower: 'blossom', flowerCells: [3] }],
  ['Cornus sericea', { flower: 'cluster', flowerCells: [3] }],
  ['Cercis', { leaf: 'round', flower: 'blossom', flowerCells: [2], flowerDensity: 1.3 }],
  ['Lagerstroemia', { leaf: 'broadleaf', leafScale: 0.75, flower: 'ball', flowerCells: [1], bark: 'mottled', flowerDensity: 1.2 }],
  ['Magnolia', { leaf: 'broadleaf', leafScale: 1.15, flower: 'trumpet', flowerCells: [2], flowerScale: 1.3, bark: 'smooth' }],
  ['Magnolia grandiflora', { leafScale: 1.3, flowerDensity: 0.6 }],
  ['Prunus', { leaf: 'broadleaf', flower: 'blossom', flowerCells: [0, 1], flowerDensity: 1.3, bark: 'smooth' }],
  ['Prunus laurocerasus', { flower: 'spike', flowerCells: [1], flowerDensity: 0.6, bark: 'rough' }],
  ['Prunus caroliniana', { flower: 'cluster', flowerCells: [1], flowerDensity: 0.6, bark: 'rough' }],
  ['Prunus persica', { fruit: '#f0a060', fruitSize: 0.07 }],
  ['Prunus avium', { fruit: '#7a1020', fruitSize: 0.03 }],
  ['Prunus salicina', { fruit: '#5a1a40', fruitSize: 0.05 }],
  ['Amelanchier', { leaf: 'round', leafScale: 0.8, flower: 'blossom', flowerCells: [1], bark: 'smooth' }],
  ['Malus', { leaf: 'broadleaf', flower: 'blossom', flowerCells: [0, 1], flowerDensity: 1.3 }],
  ['Malus domestica', { fruit: '#c0262a', fruitSize: 0.08 }],
  ['Pyrus', { leaf: 'round', flower: 'blossom', flowerCells: [0], fruit: '#c8c048', fruitSize: 0.08 }],
  ['Vitex', { leaf: 'narrow', flower: 'spike', flowerCells: [1] }],
  ['Chilopsis', { leaf: 'narrow', flower: 'cluster', flowerCells: [2] }],
  ['Parkinsonia', { leaf: 'compound', leafScale: 0.7, flower: 'cluster', flowerCells: [1], flowerDensity: 1.4, bark: 'smooth' }],
  ['Jacaranda', { leaf: 'compound', flower: 'ball', flowerCells: [1], flowerDensity: 1.3 }],
  ['Delonix', { leaf: 'compound', flower: 'blossom', flowerCells: [1], flowerDensity: 1.3 }],
  ['Chionanthus', { leaf: 'broadleaf', flower: 'cluster', flowerCells: [1] }],
  ['Syringa', { leaf: 'round', flower: 'ball', flowerCells: [1] }],
  ['Syringa reticulata', { leaf: 'broadleaf', bark: 'smooth' }],
  ['Koelreuteria', { leaf: 'compound', flower: 'ball', flowerCells: [1] }],
  ['Crataegus', { leaf: 'broadleaf', leafScale: 0.8, flower: 'blossom', flowerCells: [0], fruit: '#c02020', fruitSize: 0.03, fruitSeasons: ['fall', 'winter'] }],
  ['Oxydendrum', { leaf: 'narrow', flower: 'spike', flowerCells: [1] }],
  ['Olea', { leaf: 'narrow', leafScale: 0.7 }],
  ['Corymbia', { leaf: 'narrow', bark: 'smooth' }],
  ['Eucalyptus', { leaf: 'narrow', bark: 'smooth' }],
  ['Arbutus', { leaf: 'broadleaf', flower: 'cluster', flowerCells: [2], bark: 'smooth', fruit: '#d04a20', fruitSize: 0.025, fruitSeasons: ['fall', 'winter'] }],
  ['Laurus', { leaf: 'narrow' }],
  ['Geijera', { leaf: 'narrow' }],
  ['Schinus', { leaf: 'compound', fruit: '#e0607a', fruitSize: 0.02, fruitSeasons: ['fall', 'winter'] }],
  ['Coccoloba', { leaf: 'round', leafScale: 1.5 }],
  ['Dermatophyllum', { leaf: 'compound', flower: 'ball', flowerCells: [1] }],
  ['Citrus', { leaf: 'broadleaf', flower: 'cluster', flowerCells: [0], flowerDensity: 0.7, fruit: '#f08a1a', fruitSize: 0.08, fruitSeasons: ['fall', 'winter', 'spring'] }],
  ['Citrus meyeri', { fruit: '#f2c230', fruitSize: 0.07 }],
  ['Eriobotrya', { leaf: 'broadleaf', leafScale: 1.4, flower: 'ball', flowerCells: [1], fruit: '#f0a830', fruitSize: 0.045, fruitSeasons: ['spring'] }],
  ['Ficus carica', { leaf: 'lobed', leafCells: [0, 1], leafScale: 1.3, bark: 'smooth', fruit: '#5a3050', fruitSize: 0.05, fruitSeasons: ['summer', 'fall'] }],
  ['Ficus microcarpa', { leaf: 'broadleaf', leafScale: 0.7 }],
  ['Ficus pumila', { leaf: 'smallleaf' }],
  ['Persea', { leaf: 'broadleaf', leafScale: 1.3, fruit: '#3a4a22', fruitSize: 0.09, fruitSeasons: ['spring', 'summer', 'fall'] }],
  ['Mangifera', { leaf: 'narrow', leafScale: 1.4, flower: 'ball', flowerCells: [1], fruit: '#e8a030', fruitSize: 0.1, fruitSeasons: ['summer'] }],
  ['Punica', { leaf: 'narrow', leafScale: 0.7, flower: 'trumpet', flowerCells: [1], flowerScale: 0.6, fruit: '#b01c24', fruitSize: 0.09, fruitSeasons: ['fall'] }],
  ['Diospyros', { leaf: 'broadleaf', flower: 'cluster', flowerCells: [2], fruit: '#f08020', fruitSize: 0.07, fruitSeasons: ['fall'] }],
  ['Carya', { leaf: 'compound', leafScale: 1.2 }],
  ['Plumeria', { leaf: 'narrow', leafScale: 1.6, flower: 'blossom', flowerCells: [1], flowerScale: 1.2, bark: 'smooth' }],
  ['Heptapleurum', { leaf: 'broadleaf' }],
  // --- conifers
  ['Picea', { leaf: 'conifer', leafCells: [0, 1], shell: 'needle' }],
  ['Abies', { leaf: 'conifer', leafCells: [2, 3], shell: 'needle' }],
  ['Pseudotsuga', { leaf: 'conifer', leafCells: [2, 3], shell: 'needle' }],
  ['Tsuga', { leaf: 'conifer', leafCells: [2, 3], shell: 'needle' }],
  ['Cedrus', { leaf: 'conifer', leafCells: [0, 1], shell: 'needle' }],
  ['Sequoia', { leaf: 'conifer', leafCells: [2, 3], shell: 'needle', bark: 'fibrous' }],
  ['Taxodium', { leaf: 'conifer', leafCells: [2, 3], shell: 'needle', bark: 'fibrous' }],
  ['Metasequoia', { leaf: 'conifer', leafCells: [2, 3], shell: 'needle', bark: 'fibrous' }],
  ['Pinus', { leaf: 'needle', shell: 'needle' }],
  ['Taxus', { leaf: 'conifer', leafCells: [2, 3], shell: 'needle', fruit: '#c81e2a', fruitSize: 0.02, fruitSeasons: ['fall'] }],
  ['Thuja', { leaf: 'scale', shell: 'needle', bark: 'fibrous' }],
  ['Cupressus', { leaf: 'scale', shell: 'needle' }],
  ['Cuprocyparis', { leaf: 'scale', shell: 'needle' }],
  ['Chamaecyparis', { leaf: 'scale', shell: 'needle' }],
  ['Juniperus', { leaf: 'scale', shell: 'needle', bark: 'fibrous' }],
  ['Podocarpus', { leaf: 'narrow', leafScale: 0.6, shell: 'needle' }],
  // --- palms & cycads
  ['Washingtonia robusta', { leaf: 'palm-fan', bark: 'palm-ring', palm: { trunkR: 0.22, fronds: 22, droop: 0.5, trunks: 1, skirt: true, curve: 0.04 } }],
  ['Washingtonia filifera', { leaf: 'palm-fan', bark: 'palm-ring', palm: { trunkR: 0.42, fronds: 26, droop: 0.5, trunks: 1, skirt: true, curve: 0.02 } }],
  ['Trachycarpus', { leaf: 'palm-fan', bark: 'fibrous', palm: { trunkR: 0.12, fronds: 16, droop: 0.35, trunks: 1, curve: 0.05 } }],
  ['Sabal', { leaf: 'palm-fan', bark: 'palm-boot', palm: { trunkR: 0.24, fronds: 20, droop: 0.55, trunks: 1, curve: 0.04 } }],
  ['Chamaerops', { leaf: 'palm-fan', bark: 'fibrous', palm: { trunkR: 0.1, fronds: 12, droop: 0.25, trunks: 4, curve: 0.25 } }],
  ['Bismarckia', { leaf: 'palm-fan', bark: 'palm-ring', palm: { trunkR: 0.35, fronds: 18, droop: 0.4, trunks: 1, curve: 0.02 } }],
  ['Syagrus', { leaf: 'palm-feather', bark: 'palm-ring', palm: { trunkR: 0.2, fronds: 14, droop: 0.85, trunks: 1, curve: 0.04, frondCell: 0 } }],
  ['Phoenix', { leaf: 'palm-feather', bark: 'palm-boot', palm: { trunkR: 0.3, fronds: 28, droop: 0.35, trunks: 1, curve: 0.03, frondCell: 1 } }],
  ['Phoenix canariensis', { palm: { trunkR: 0.45, fronds: 36, droop: 0.55, trunks: 1, curve: 0.02, frondCell: 1 } }],
  ['Phoenix roebelenii', { palm: { trunkR: 0.07, fronds: 16, droop: 0.6, trunks: -3, curve: 0.12, frondCell: 0 } }],
  ['Butia', { leaf: 'palm-feather', bark: 'palm-boot', palm: { trunkR: 0.3, fronds: 18, droop: 0.95, trunks: 1, curve: 0.03, frondCell: 1 } }],
  ['Wodyetia', { leaf: 'palm-feather', bark: 'palm-ring', palm: { trunkR: 0.15, fronds: 10, droop: 0.7, trunks: 1, crownshaft: '#6a8a40', curve: 0.03, frondCell: 0 } }],
  ['Roystonea', { leaf: 'palm-feather', bark: 'smooth', palm: { trunkR: 0.3, fronds: 14, droop: 0.75, trunks: 1, crownshaft: '#5a8a3a', swollen: true, curve: 0.01, frondCell: 0 } }],
  ['Dypsis', { leaf: 'palm-feather', bark: 'palm-ring', palm: { trunkR: 0.04, fronds: 6, droop: 0.6, trunks: 7, curve: 0.18, frondCell: 0 } }],
  ['Cocos', { leaf: 'palm-feather', bark: 'palm-ring', palm: { trunkR: 0.2, fronds: 20, droop: 0.9, trunks: 1, curve: 0.25, frondCell: 0 }, fruit: '#6a7a2a', fruitSize: 0.25, fruitSeasons: ['spring', 'summer', 'fall', 'winter'] }],
  ['Cycas', { leaf: 'palm-feather', bark: 'palm-boot', palm: { trunkR: 0.15, fronds: 24, droop: 0.15, trunks: 1, curve: 0.02, frondCell: 1 } }],
  ['Zamia', { leaf: 'palm-feather', bark: 'palm-boot', palm: { trunkR: 0.06, fronds: 16, droop: 0.2, trunks: 1, curve: 0, frondCell: 1 } }],
  ['Dicksonia', { leaf: 'fern', leafCells: [1], bark: 'fibrous', palm: { trunkR: 0.18, fronds: 16, droop: 0.6, trunks: 1, curve: 0.03, frondCell: 1 } }],
  // --- shrubs
  ['Buxus', { leaf: 'smallleaf', shell: 'leaf' }],
  ['Ilex', { leaf: 'broadleaf', leafScale: 0.8, fruit: '#c01818', fruitSize: 0.03, fruitSeasons: ['fall', 'winter'] }],
  ['Ilex crenata', { leaf: 'smallleaf', fruit: undefined }],
  ['Ilex glabra', { leaf: 'smallleaf', fruit: undefined }],
  ['Ilex vomitoria', { leaf: 'smallleaf', fruit: '#c82020' }],
  ['Rhododendron', { leaf: 'broadleaf', flower: 'ball', flowerCells: [0], flowerScale: 0.8, flowerDensity: 1.2 }],
  ['Rhododendron Encore', { leaf: 'broadleaf', leafScale: 0.6, flower: 'cluster', flowerCells: [0], flowerDensity: 1.5 }],
  ['Rhododendron pulchrum', { leaf: 'broadleaf', leafScale: 0.6, flower: 'cluster', flowerCells: [0], flowerDensity: 1.6 }],
  ['Hydrangea', { leaf: 'broadleaf', leafScale: 1.15, flower: 'ball', flowerCells: [0], flowerScale: 1.1 }],
  ['Hydrangea paniculata', { flower: 'ball', flowerCells: [1], flowerScale: 1.2, flowerDensity: 1.3 }],
  ['Hydrangea quercifolia', { leaf: 'lobed', leafCells: [2, 3], leafScale: 1.2, flower: 'ball', flowerCells: [1] }],
  ['Hydrangea anomala', { flower: 'ball', flowerCells: [0], flowerScale: 0.8 }],
  ['Rosa', { leaf: 'compound', leafScale: 0.7, flower: 'ball', flowerCells: [3], flowerScale: 0.55, flowerDensity: 1.3 }],
  ['Rosa rugosa', { fruit: '#d0301e', fruitSize: 0.025, fruitSeasons: ['fall'] }],
  ['Syringa meyeri', { leaf: 'round', leafScale: 0.7 }],
  ['Forsythia', { leaf: 'broadleaf', flower: 'blossom', flowerCells: [2], flowerDensity: 1.8 }],
  ['Spiraea', { leaf: 'smallleaf', flower: 'cluster', flowerCells: [3] }],
  ['Spiraea vanhouttei', { flower: 'blossom', flowerCells: [0], flowerDensity: 1.6 }],
  ['Weigela', { leaf: 'broadleaf', flower: 'cluster', flowerCells: [2], flowerDensity: 1.3 }],
  ['Buddleja', { leaf: 'narrow', flower: 'ball', flowerCells: [1], flowerScale: 0.9 }],
  ['Gardenia', { leaf: 'broadleaf', flower: 'ball', flowerCells: [3], flowerScale: 0.7 }],
  ['Camellia', { leaf: 'broadleaf', flower: 'ball', flowerCells: [3], flowerScale: 0.8 }],
  ['Abelia', { leaf: 'smallleaf', flower: 'cluster', flowerCells: [2] }],
  ['Dasiphora', { leaf: 'compound', leafScale: 0.6, flower: 'cluster', flowerCells: [0] }],
  ['Fothergilla', { leaf: 'round', flower: 'spike', flowerCells: [3], flowerScale: 0.6 }],
  ['Clethra', { leaf: 'broadleaf', flower: 'spike', flowerCells: [1] }],
  ['Callistemon', { leaf: 'narrow', flower: 'spike', flowerCells: [3] }],
  ['Callicarpa', { leaf: 'broadleaf', flower: 'cluster', flowerCells: [1], fruit: '#9a3ab8', fruitSize: 0.035, fruitSeasons: ['fall'] }],
  ['Hamamelis', { leaf: 'round', flower: 'blossom', flowerCells: [2], flowerDensity: 1.6 }],
  ['Pieris', { leaf: 'narrow', flower: 'spike', flowerCells: [1] }],
  ['Caesalpinia', { leaf: 'compound', flower: 'cluster', flowerCells: [2] }],
  ['Ceanothus', { leaf: 'smallleaf', flower: 'cluster', flowerCells: [3], flowerDensity: 1.6 }],
  ['Leucophyllum', { leaf: 'smallleaf', flower: 'cluster', flowerCells: [0] }],
  ['Calliandra', { leaf: 'compound', flower: 'cluster', flowerCells: [3] }],
  ['Rhaphiolepis', { leaf: 'broadleaf', leafScale: 0.7, flower: 'cluster', flowerCells: [0] }],
  ['Loropetalum', { leaf: 'smallleaf', flower: 'cluster', flowerCells: [1], flowerDensity: 1.4 }],
  ['Hibiscus', { leaf: 'broadleaf', flower: 'trumpet', flowerCells: [1] }],
  ['Nerium', { leaf: 'narrow', flower: 'cluster', flowerCells: [0] }],
  ['Plumbago', { leaf: 'round', leafScale: 0.6, flower: 'cluster', flowerCells: [0], flowerDensity: 1.3 }],
  ['Viburnum', { leaf: 'broadleaf', flower: 'ball', flowerCells: [0], flowerScale: 0.8 }],
  ['Viburnum odoratissimum', { leafScale: 1.2 }],
  ['Hamelia', { leaf: 'broadleaf', flower: 'cluster', flowerCells: [2] }],
  ['Ixora', { leaf: 'broadleaf', flower: 'cluster', flowerCells: [3] }],
  ['Ligustrum', { leaf: 'broadleaf', leafScale: 0.7, flower: 'ball', flowerCells: [1], flowerScale: 0.6 }],
  ['Photinia', { leaf: 'broadleaf' }],
  ['Syzygium', { leaf: 'broadleaf', leafScale: 0.7 }],
  ['Clusia', { leaf: 'round' }],
  ['Chrysobalanus', { leaf: 'round' }],
  ['Morella', { leaf: 'narrow' }],
  ['Pittosporum', { leaf: 'broadleaf', leafScale: 0.8, flower: 'cluster', flowerCells: [1], flowerDensity: 0.6 }],
  ['Nandina', { leaf: 'compound', flower: 'ball', flowerCells: [1], flowerScale: 0.6, fruit: '#c81e1e', fruitSize: 0.03, fruitSeasons: ['fall', 'winter'] }],
  ['Euonymus', { leaf: 'broadleaf', leafScale: 0.6 }],
  ['Larrea', { leaf: 'smallleaf', flower: 'cluster', flowerCells: [1] }],
  ['Heteromeles', { leaf: 'broadleaf', flower: 'cluster', flowerCells: [1], fruit: '#c81e1e', fruitSize: 0.03, fruitSeasons: ['fall', 'winter'] }],
  ['Arctostaphylos', { leaf: 'round', leafScale: 0.6, flower: 'cluster', flowerCells: [2], bark: 'smooth' }],
  ['Arctostaphylos uva-ursi', { leaf: 'smallleaf', fruit: '#c02020', fruitSize: 0.02, fruitSeasons: ['fall', 'winter'] }],
  ['Mahonia', { leaf: 'broadleaf', flower: 'spike', flowerCells: [1], fruit: '#3a3a8a', fruitSize: 0.025, fruitSeasons: ['summer'] }],
  ['Berberis', { leaf: 'smallleaf', fruit: '#c02020', fruitSize: 0.02, fruitSeasons: ['fall', 'winter'] }],
  ['Physocarpus', { leaf: 'lobed', leafCells: [0, 1], leafScale: 0.7, flower: 'ball', flowerCells: [0], flowerScale: 0.5 }],
  ['Cotinus', { leaf: 'round', flower: 'plume', flowerCells: [2], flowerScale: 1.2, flowerDensity: 1.4 }],
  ['Salvia rosmarinus', { leaf: 'conifer', leafCells: [2, 3], flower: 'cluster', flowerCells: [1] }],
  ['Westringia', { leaf: 'conifer', leafCells: [2, 3], flower: 'cluster', flowerCells: [1] }],
  ['Vaccinium', { leaf: 'broadleaf', leafScale: 0.6, flower: 'cluster', flowerCells: [2], fruit: '#3a4a8a', fruitSize: 0.02, fruitSeasons: ['summer'] }],
  ['Crassula', { leaf: 'succulent', flower: 'cluster', flowerCells: [1] }],
  ['Codiaeum', { leaf: 'broadleaf', leafScale: 1.2 }],
  // --- perennials & annuals
  ['Lavandula', { leaf: 'narrow', leafScale: 0.5, flower: 'spike', flowerCells: [0], flowerDensity: 1.4 }],
  ['Salvia', { leaf: 'narrow', leafScale: 0.6, flower: 'spike', flowerCells: [1] }],
  ['Salvia greggii', { leaf: 'smallleaf', flower: 'cluster', flowerCells: [2], flowerDensity: 1.3 }],
  ['Salvia yangii', { leaf: 'narrow', leafScale: 0.5, flower: 'spike', flowerCells: [1] }],
  ['Nepeta', { leaf: 'smallleaf', flower: 'spike', flowerCells: [1], flowerDensity: 1.4 }],
  ['Echinacea', { leaf: 'narrow', flower: 'daisy', flowerCells: [1] }],
  ['Rudbeckia', { leaf: 'broadleaf', leafScale: 0.7, flower: 'daisy', flowerCells: [2] }],
  ['Leucanthemum', { leaf: 'narrow', flower: 'daisy', flowerCells: [0] }],
  ['Hemerocallis', { leaf: 'grass', grass: 'strap', flower: 'trumpet', flowerCells: [0] }],
  ['Hosta', { leaf: 'bigleaf', leafCells: [0], flower: 'spike', flowerCells: [1], flowerScale: 0.8 }],
  ["Hosta 'Sum", { leafCells: [2] }],
  ['Heuchera', { leaf: 'bigleaf', leafCells: [2], flower: 'cluster', flowerCells: [1], flowerDensity: 0.5 }],
  ['Astilbe', { leaf: 'compound', leafScale: 0.6, flower: 'spike', flowerCells: [2] }],
  ['Paeonia', { leaf: 'compound', flower: 'ball', flowerCells: [3], flowerScale: 1.4 }],
  ['Iris', { leaf: 'grass', grass: 'strap', flower: 'trumpet', flowerCells: [0] }],
  ['Agapanthus', { leaf: 'grass', grass: 'strap', flower: 'ball', flowerCells: [2] }],
  ['Phlox paniculata', { leaf: 'narrow', flower: 'ball', flowerCells: [0], flowerScale: 0.8 }],
  ['Phlox subulata', { leaf: 'smallleaf', flower: 'cluster', flowerCells: [0], flowerDensity: 1.8 }],
  ['Monarda', { leaf: 'broadleaf', leafScale: 0.6, flower: 'cluster', flowerCells: [3] }],
  ['Achillea', { leaf: 'compound', leafScale: 0.6, flower: 'cluster', flowerCells: [3] }],
  ['Coreopsis', { leaf: 'narrow', leafScale: 0.5, flower: 'daisy', flowerCells: [3], flowerDensity: 1.4 }],
  ['Gaillardia', { leaf: 'narrow', leafScale: 0.6, flower: 'daisy', flowerCells: [3], flowerDensity: 1.4 }],
  ['Penstemon', { leaf: 'narrow', flower: 'spike', flowerCells: [1] }],
  ['Kniphofia', { leaf: 'grass', grass: 'strap', flower: 'spike', flowerCells: [3] }],
  ['Helleborus', { leaf: 'lobed', leafCells: [0, 1], flower: 'blossom', flowerCells: [1] }],
  ['Lamprocapnos', { leaf: 'compound', flower: 'cluster', flowerCells: [2] }],
  ['Aquilegia', { leaf: 'compound', leafScale: 0.6, flower: 'cluster', flowerCells: [2] }],
  ['Eutrochium', { leaf: 'narrow', flower: 'cluster', flowerCells: [3], flowerScale: 1.5 }],
  ['Asclepias', { leaf: 'narrow', flower: 'cluster', flowerCells: [3] }],
  ['Hylotelephium', { leaf: 'succulent', flower: 'cluster', flowerCells: [3], flowerDensity: 1.3 }],
  ['Sedum', { leaf: 'succulent', flower: 'cluster', flowerCells: [1] }],
  ['Allium', { leaf: 'grass', flower: 'ball', flowerCells: [2], flowerScale: 1.1 }],
  ['Baptisia', { leaf: 'compound', flower: 'spike', flowerCells: [1] }],
  ['Baileya', { leaf: 'smallleaf', flower: 'daisy', flowerCells: [3], flowerDensity: 1.3 }],
  ['Lantana', { leaf: 'broadleaf', leafScale: 0.5, flower: 'cluster', flowerCells: [3], flowerDensity: 1.3 }],
  ['Petunia', { leaf: 'broadleaf', leafScale: 0.5, flower: 'cluster', flowerCells: [0], flowerDensity: 1.6 }],
  ['Tagetes', { leaf: 'compound', leafScale: 0.5, flower: 'ball', flowerCells: [3], flowerScale: 0.5, flowerDensity: 1.5 }],
  ['Impatiens', { leaf: 'broadleaf', leafScale: 0.5, flower: 'cluster', flowerCells: [0], flowerDensity: 1.5 }],
  ['Begonia', { leaf: 'round', leafScale: 0.5, flower: 'cluster', flowerCells: [0], flowerDensity: 1.4 }],
  ['Zinnia', { leaf: 'narrow', flower: 'daisy', flowerCells: [3] }],
  ['Pelargonium', { leaf: 'round', leafScale: 0.6, flower: 'ball', flowerCells: [0], flowerScale: 0.5 }],
  ['Coleus', { leaf: 'broadleaf', leafScale: 0.7 }],
  ['Lobularia', { leaf: 'smallleaf', flower: 'cluster', flowerCells: [1], flowerDensity: 1.8 }],
  ['Antirrhinum', { leaf: 'narrow', flower: 'spike', flowerCells: [1] }],
  ['Jacobaea', { leaf: 'lobed', leafCells: [2, 3], leafScale: 0.5 }],
  ['Viola', { leaf: 'round', leafScale: 0.5, flower: 'cluster', flowerCells: [0], flowerDensity: 1.5 }],
  ['Catharanthus', { leaf: 'broadleaf', leafScale: 0.5, flower: 'cluster', flowerCells: [0], flowerDensity: 1.4 }],
  ['Helianthus', { leaf: 'broadleaf', leafScale: 1.3, flower: 'daisy', flowerCells: [2], flowerScale: 2.2 }],
  ['Cosmos', { leaf: 'compound', leafScale: 0.6, flower: 'daisy', flowerCells: [0] }],
  ['Eschscholzia', { leaf: 'compound', leafScale: 0.5, flower: 'blossom', flowerCells: [1], flowerDensity: 1.4 }],
  ['Phormium', { leafStyle: 'strap' }],
  // --- grasses
  ['Calamagrostis', { leaf: 'grass', grass: 'upright', flower: 'plume', flowerCells: [1] }],
  ['Miscanthus', { leaf: 'grass', grass: 'arching', flower: 'plume', flowerCells: [0] }],
  ['Festuca', { leaf: 'grass', grass: 'tuft', flower: 'plume', flowerCells: [1], flowerScale: 0.5 }],
  ['Muhlenbergia capillaris', { leaf: 'grass', grass: 'tuft', flower: 'plume', flowerCells: [2], flowerDensity: 1.8 }],
  ['Muhlenbergia rigens', { leaf: 'grass', grass: 'tuft', flower: 'plume', flowerCells: [1] }],
  ['Pennisetum', { leaf: 'grass', grass: 'arching', flower: 'plume', flowerCells: [3] }],
  ['Panicum', { leaf: 'grass', grass: 'upright', flower: 'plume', flowerCells: [2] }],
  ['Schizachyrium', { leaf: 'grass', grass: 'upright', flower: 'plume', flowerCells: [2] }],
  ['Sporobolus', { leaf: 'grass', grass: 'tuft', flower: 'plume', flowerCells: [2] }],
  ['Nassella', { leaf: 'grass', grass: 'tuft', flower: 'plume', flowerCells: [2] }],
  ['Hakonechloa', { leaf: 'grass', grass: 'arching' }],
  ['Cortaderia', { leaf: 'grass', grass: 'arching', flower: 'plume', flowerCells: [0], flowerScale: 1.4 }],
  ['Carex', { leaf: 'grass', grass: 'arching' }],
  ['Helictotrichon', { leaf: 'grass', grass: 'tuft', flower: 'plume', flowerCells: [1] }],
  ['Chasmanthium', { leaf: 'grass', grass: 'arching', flower: 'plume', flowerCells: [2] }],
  ['Liriope', { leaf: 'grass', grass: 'strap', flower: 'spike', flowerCells: [1], flowerScale: 0.6 }],
  ['Ophiopogon', { leaf: 'grass', grass: 'strap' }],
  // --- groundcovers
  ['Thymus', { leaf: 'smallleaf', flower: 'cluster', flowerCells: [1], flowerDensity: 1.5 }],
  ['Vinca', { leaf: 'broadleaf', leafScale: 0.5, flower: 'cluster', flowerCells: [0] }],
  ['Pachysandra', { leaf: 'broadleaf', leafScale: 0.6, flower: 'spike', flowerCells: [1], flowerScale: 0.4 }],
  ['Ajuga', { leaf: 'round', leafScale: 0.6, flower: 'spike', flowerCells: [1], flowerScale: 0.4 }],
  ['Lysimachia', { leaf: 'round', leafScale: 0.4 }],
  ['Stachys', { leaf: 'broadleaf', leafScale: 0.6, flower: 'spike', flowerCells: [1], flowerScale: 0.5 }],
  ['Trachelospermum', { leaf: 'broadleaf', leafScale: 0.6, flower: 'cluster', flowerCells: [0] }],
  ['Delosperma', { leaf: 'succulent', flower: 'daisy', flowerCells: [3], flowerDensity: 1.6 }],
  ['Cerastium', { leaf: 'smallleaf', flower: 'cluster', flowerCells: [0], flowerDensity: 1.5 }],
  ['Galium', { leaf: 'smallleaf', flower: 'cluster', flowerCells: [1] }],
  ['Arachis', { leaf: 'round', leafScale: 0.5, flower: 'cluster', flowerCells: [0] }],
  // --- ferns
  ['Nephrolepis', { leaf: 'fern', leafCells: [0] }],
  ['Athyrium', { leaf: 'fern', leafCells: [1] }],
  ['Matteuccia', { leaf: 'fern', leafCells: [1] }],
  ['Polystichum', { leaf: 'fern', leafCells: [0] }],
  ['Dryopteris', { leaf: 'fern', leafCells: [1] }],
  ['Osmundastrum', { leaf: 'fern', leafCells: [1] }],
  ['Adiantum', { leaf: 'fern', leafCells: [1] }],
  ['Cyrtomium', { leaf: 'fern', leafCells: [0] }],
  ['Asparagus', { leaf: 'conifer', leafCells: [2, 3] }],
  // --- vines
  ['Clematis', { leaf: 'broadleaf', flower: 'blossom', flowerCells: [1], flowerScale: 1.2 }],
  ['Wisteria', { leaf: 'compound', flower: 'spike', flowerCells: [1], hanging: true, flowerDensity: 1.5, bark: 'smooth' }],
  ['Bougainvillea', { leaf: 'round', leafScale: 0.7, flower: 'blossom', flowerCells: [0], flowerDensity: 1.8 }],
  ['Hedera', { leaf: 'lobed', leafCells: [0, 1], leafScale: 0.6 }],
  ['Parthenocissus tricuspidata', { leaf: 'lobed', leafCells: [0, 1] }],
  ['Parthenocissus quinquefolia', { leaf: 'compound' }],
  ['Gelsemium', { leaf: 'narrow', flower: 'cluster', flowerCells: [2], flowerDensity: 1.4 }],
  ['Campsis', { leaf: 'compound', flower: 'cluster', flowerCells: [2] }],
  ['Lonicera', { leaf: 'round', flower: 'cluster', flowerCells: [2] }],
  ['Passiflora', { leaf: 'lobed', leafCells: [0, 1], flower: 'blossom', flowerCells: [1] }],
  ['Mandevilla', { leaf: 'broadleaf', flower: 'cluster', flowerCells: [0], flowerScale: 1.4 }],
  // --- tropicals
  ['Musa', { leaf: 'banana', leafCells: [0] }],
  ['Strelitzia', { leaf: 'banana', leafCells: [1], flower: 'trumpet', flowerCells: [3] }],
  ['Strelitzia nicolai', { leaf: 'banana', leafCells: [0], bark: 'smooth' }],
  ['Colocasia', { leaf: 'bigleaf', leafCells: [1] }],
  ['Canna', { leaf: 'banana', leafCells: [1], flower: 'trumpet', flowerCells: [0] }],
  ['Heliconia', { leaf: 'banana', leafCells: [1], flower: 'spike', flowerCells: [3] }],
  ['Thaumatophyllum', { leaf: 'bigleaf', leafCells: [3] }],
  ['Cordyline', { leafStyle: 'strap' }],
  ['Cordyline fruticosa', { leafStyle: 'vase' }],
  // --- succulents & cacti
  ['Agave', { leafStyle: 'agave' }],
  ['Aloe', { leafStyle: 'aloe', flower: 'spike', flowerCells: [3] }],
  ['Dracaena', { leafStyle: 'sword' }],
  ['Aechmea', { leafStyle: 'vase', flower: 'cluster', flowerCells: [3] }],
  ['Fouquieria', { leafStyle: 'cane', flower: 'spike', flowerCells: [3] }],
  ['Yucca', { flower: 'ball', flowerCells: [1], bark: 'fibrous' }],
  ['Hesperaloe', { flower: 'spike', flowerCells: [1] }],
  ['Dasylirion', { flower: 'spike', flowerCells: [1] }],
  ['Beaucarnea', { bark: 'rough' }],
  ['Echinocactus', { spine: '#e8d070', flower: 'blossom', flowerCells: [1] }],
  ['Ferocactus', { spine: '#c08060', flower: 'blossom', flowerCells: [1] }],
  ['Echinocereus', { spine: '#e0d8c0', flower: 'blossom', flowerCells: [1] }],
  ['Mammillaria', { spine: '#f0ece0', flower: 'blossom', flowerCells: [1] }],
  ['Carnegiea', { spine: '#c8c0a0', flower: 'blossom', flowerCells: [1] }],
  ['Stenocereus', { spine: '#b0a890', flower: 'blossom', flowerCells: [1] }],
  ['Pachycereus', { spine: '#e8e4d8', flower: 'blossom', flowerCells: [1] }],
  ['Opuntia', { spine: '#d8d0b0', flower: 'blossom', flowerCells: [1], fruit: '#9a1f50', fruitSize: 0.05, fruitSeasons: ['fall'] }],
  ['Echeveria', { flower: 'cluster', flowerCells: [2] }],
  ['Aeonium', { flower: 'ball', flowerCells: [1] }],
  ['Sempervivum', { flower: 'cluster', flowerCells: [0] }],
];

function normalizeName(b: string): string {
  return b.replace(/×\s*/g, '').replace(/\s+/g, ' ').trim();
}

function matches(name: string, prefix: string): boolean {
  if (!name.startsWith(prefix)) return false;
  const next = name.charAt(prefix.length);
  return next === '' || next === ' ' || next === "'" || prefix.endsWith("'") || /[^a-z]/i.test(next) || prefix.includes("'");
}

const traitCache = new Map<string, Traits>();

function formDefaults(def: PlantDef): Traits {
  const f = def.form;
  const c = def.category;
  let leaf = 'broadleaf' as LeafKind;
  if (f === 'pyramidal-conifer' || f === 'columnar-conifer') leaf = 'conifer';
  else if (f === 'pine') leaf = 'needle';
  else if (f === 'fan-palm') leaf = 'palm-fan';
  else if (f === 'feather-palm') leaf = 'palm-feather';
  else if (f === 'grass-clump') leaf = 'grass';
  else if (f === 'fern') leaf = 'fern';
  else if (f === 'bamboo') leaf = 'narrow';
  else if (f === 'banana') leaf = 'banana';
  else if (f === 'boxwood' || f === 'hedge-block' || f.startsWith('topiary')) leaf = 'smallleaf';
  else if (f === 'groundcover-mat') leaf = 'smallleaf';
  else if (f === 'tall-flower') leaf = 'narrow';
  let flower: FlowerKind = 'cluster';
  if (c === 'shade-tree' || c === 'ornamental-tree' || c === 'evergreen-tree' || c === 'fruit-tree') flower = 'blossom';
  else if (c === 'perennial' || c === 'annual') flower = f === 'tall-flower' ? 'daisy' : 'cluster';
  else if (c === 'grass') flower = 'plume';
  else if (c === 'rose') flower = 'ball';
  else if (c === 'tropical') flower = 'trumpet';
  else if (c === 'succulent' || c === 'cactus') flower = 'blossom';
  let bark: BarkKind = 'rough';
  if (f === 'fan-palm' || f === 'feather-palm') bark = 'palm-ring';
  else if (f === 'multi-stem-tree') bark = 'smooth';
  const isNeedle = (['conifer', 'needle', 'scale'] as LeafKind[]).includes(leaf);
  return {
    leaf,
    leafScale: 1,
    flower,
    flowerCells: c === 'rose' ? [3] : undefined,
    flowerScale: 1,
    flowerDensity: 1,
    bark,
    shell: isNeedle ? 'needle' : 'leaf',
    fruitSize: 0.05,
    fruitSeasons: def.evergreen ? ['fall', 'winter'] : ['summer', 'fall'],
    marcescent: false,
    colorMix: false,
    hanging: false,
    grass: 'arching',
  };
}

export function getTraits(def: PlantDef): Traits {
  const key = def.id + '|' + def.botanical + '|' + def.form + '|' + def.category;
  const cached = traitCache.get(key);
  if (cached) return cached;
  const t = formDefaults(def);
  const name = normalizeName(def.botanical);
  const hits = GENUS.filter(([p]) => matches(name, normalizeName(p))).sort((a, b) => a[0].length - b[0].length);
  for (const [, partial] of hits) {
    for (const k of Object.keys(partial) as (keyof Traits)[]) {
      (t as unknown as Record<string, unknown>)[k] = partial[k];
    }
  }
  // Juniper/thuja used as topiary or hedges keep needle shells.
  if (t.leaf === 'conifer' || t.leaf === 'needle' || t.leaf === 'scale') t.shell = 'needle';
  // Palms without explicit params get generic ones.
  if ((def.form === 'fan-palm' || def.form === 'feather-palm') && !t.palm) {
    t.palm = {
      trunkR: Math.max(0.06, Math.min(0.4, def.height * 0.012 + def.spread * 0.02)),
      fronds: def.form === 'fan-palm' ? 18 : 16,
      droop: 0.5,
      trunks: 1,
      curve: 0.03,
      frondCell: def.form === 'feather-palm' ? 0 : undefined,
    };
  }
  if (def.form === 'feather-palm' && t.leaf !== 'fern') t.leaf = 'palm-feather';
  if (def.form === 'fan-palm') t.leaf = 'palm-fan';
  if (def.tags?.includes('color-mix')) t.colorMix = true;
  // Deciduous-only fruit seasons for evergreen berry plants should include winter.
  traitCache.set(key, t);
  return t;
}
