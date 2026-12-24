'use strict';
/**
 * Login test data – lifted 1:1 from LoginTest.java and turned into a data table, so the
 * same spec body drives every scenario (data-driven testing instead of 5 copy/pasted methods).
 *
 *  username / password may be a string or a function (resolved lazily at run time so secrets
 *  are only read when the test executes).
 *  validator:  'status'      -> LoginPage.getLoginStatus()      (toast text / redirect)
 *              'placeholder' -> LoginPage.placeHolderValidation() (inline form validation)
 */
const { FrameworkConstants } = require('../config/constants');

const loginScenarios = [
  {
    priority: 1,
    name: 'Login | Invalid Password',
    username: () => FrameworkConstants.LOGIN_EMAIL,
    password: 'wrongPass',
    validator: 'status',
    expected: 'Invalid Credentials.',
    failureMessage: 'Invalid Password Test Failed.',
    tags: ['@login', '@regression'],
  },
  {
    priority: 2,
    name: 'Login | Invalid Username',
    username: 'wrongUser@example.com',
    password: () => FrameworkConstants.LOGIN_PASSWORD,
    validator: 'status',
    expected: 'Entered user ID or password is incorrect!',
    failureMessage: 'Invalid Username Test Failed.',
    tags: ['@login', '@regression'],
  },
  {
    priority: 3,
    name: 'Login | Invalid Username and Password',
    username: 'wrongUser@example.com',
    password: 'wrongPass',
    validator: 'status',
    expected: 'Entered user ID or password is incorrect!',
    failureMessage: 'Invalid Username & Password Test Failed.',
    tags: ['@login', '@regression'],
  },
  {
    priority: 4,
    name: 'Login | SQL Injection Attempt',
    username: "' OR '1'='1'",
    password: "' OR '1'='1'",
    validator: 'placeholder',
    expected: 'Invalid email address',
    failureMessage: 'SQL Injection Test Failed.',
    tags: ['@login', '@regression', '@security'],
  },
  {
    priority: 5,
    name: 'Login | Valid Login',
    username: () => FrameworkConstants.LOGIN_EMAIL,
    password: () => FrameworkConstants.LOGIN_PASSWORD,
    validator: 'status',
    expected: 'Login Successful',
    failureMessage: 'Valid Login Test Failed.',
    tags: ['@login', '@smoke', '@regression'],
  },
];

const resolve = (value) => (typeof value === 'function' ? value() : value);

module.exports = { loginScenarios, resolve };
