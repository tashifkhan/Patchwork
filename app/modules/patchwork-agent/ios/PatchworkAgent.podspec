Pod::Spec.new do |s|
  s.name           = 'PatchworkAgent'
  s.version        = '1.0.0'
  s.summary        = 'Keeps an assistant run alive while Patchwork is in the background'
  s.description    = 'Holds a UIKit background task while an assistant is working'
  s.license        = 'MIT'
  s.author         = 'Patchwork'
  s.homepage       = 'https://github.com/tashifkhan/patchwork'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = "**/*.{h,m,swift}"
end
