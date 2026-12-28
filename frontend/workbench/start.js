// Lattice workbench section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("workbench", function (__lattice_env) {
    "use strict";

    return function initializeSection() {

  window.LatticeWorkbench = { renderResult: __lattice_env.renderResult, select: __lattice_env.select, mods: __lattice_env.mods, isRunning: () => !!__lattice_env.controller, selected: () => __lattice_env.selected, runBackground: __lattice_env.runBackground, cancelBackground: __lattice_env.cancelBackground, isBackgroundRunning: () => !!__lattice_env.backgroundRun };

  __lattice_env.buildNavigation();

  __lattice_env.populatePhoneCountries();

  __lattice_env.select(__lattice_env.selected);
    };
  });
})(window.__LatticeFrontend);
