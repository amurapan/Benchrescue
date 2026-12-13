{
  description = "BenchRescue isolated development tools (Node 24 and Chromium)";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/9166c1c574e359658c018c4a8a852ded7e553a18";
  outputs = { self, nixpkgs }: {
    devShells.x86_64-linux.default = let pkgs = import nixpkgs { system = "x86_64-linux"; }; in pkgs.mkShell {
      packages = [ pkgs.nodejs_24 pkgs.chromium ];
      BENCHRESCUE_CHROMIUM = "${pkgs.chromium}/bin/chromium";
    };
  };
}
